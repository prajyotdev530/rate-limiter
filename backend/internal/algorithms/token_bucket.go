// Package algorithms — Token Bucket implementation.
//
// The Token Bucket algorithm allows smooth request handling with burst support.
// Tokens accumulate at a steady rate (limit/window). A request consumes one token.
// When the bucket is empty, requests are rejected until tokens refill.
//
// Redis data model (Hash at key "tb:{key}"):
//   tokens      — current token count (float stored as string)
//   last_refill — unix timestamp (nanoseconds) of last refill
//
// All state mutations are performed atomically via a single Lua script
// to prevent race conditions under concurrent requests.
package algorithms

import (
	"context"
	"math"
	"time"

	"github.com/redis/go-redis/v9"
)

// tokenBucketLua is the atomic Lua script for the token bucket algorithm.
// It runs inside Redis as a single atomic operation, so no two goroutines
// can read/modify the bucket state simultaneously.
//
// KEYS[1]  — Redis key for this bucket (e.g., "tb:apikey123:127.0.0.1")
// ARGV[1]  — max tokens (= request limit)
// ARGV[2]  — refill rate: tokens per nanosecond (limit / window_ns)
// ARGV[3]  — current unix time in nanoseconds
// ARGV[4]  — TTL in seconds (window * 2 for safety)
//
// Returns: {allowed (0|1), remaining_floor, reset_unix_ns}
const tokenBucketLua = `
local key        = KEYS[1]
local max_tokens = tonumber(ARGV[1])
local rate       = tonumber(ARGV[2])   -- tokens per nanosecond
local now_ns     = tonumber(ARGV[3])
local ttl        = tonumber(ARGV[4])

-- Load existing state or initialise a full bucket
local data = redis.call("HMGET", key, "tokens", "last_refill")
local tokens     = tonumber(data[1]) or max_tokens
local last_refill= tonumber(data[2]) or now_ns

-- Refill: add tokens proportional to elapsed time
local elapsed = math.max(0, now_ns - last_refill)
tokens = math.min(max_tokens, tokens + elapsed * rate)

local allowed   = 0
local remaining = math.floor(tokens)

if tokens >= 1 then
    tokens  = tokens - 1
    allowed = 1
    remaining = math.floor(tokens)
end

-- Persist updated state with TTL refresh
redis.call("HMSET", key, "tokens", tostring(tokens), "last_refill", tostring(now_ns))
redis.call("EXPIRE", key, ttl)

-- reset_ns: time until bucket is full (all tokens refilled from current level)
local missing   = max_tokens - tokens
local reset_ns  = now_ns + math.ceil(missing / rate)

return {allowed, remaining, reset_ns}
`

// TokenBucket implements the RateLimiter interface using a token bucket
// stored atomically in Redis.
type TokenBucket struct {
	rdb *redis.Client
}

// NewTokenBucket creates a new TokenBucket rate limiter backed by Redis.
func NewTokenBucket(rdb *redis.Client) *TokenBucket {
	return &TokenBucket{rdb: rdb}
}

// Name returns the algorithm identifier.
func (tb *TokenBucket) Name() string {
	return "token_bucket"
}

// Allow checks whether a request should be permitted using the token bucket algorithm.
// It runs a single atomic Lua script against Redis to prevent race conditions.
func (tb *TokenBucket) Allow(ctx context.Context, key string, limit int, window time.Duration) (bool, int, time.Time, error) {
	redisKey := "tb:" + key
	nowNs := time.Now().UnixNano()

	// Refill rate: tokens added per nanosecond
	ratePerNs := float64(limit) / float64(window.Nanoseconds())

	// TTL is 2× window to ensure state survives a full idle window
	ttlSecs := int(window.Seconds()) * 2
	if ttlSecs < 10 {
		ttlSecs = 10
	}

	result, err := tb.rdb.Eval(ctx, tokenBucketLua, []string{redisKey},
		limit, ratePerNs, nowNs, ttlSecs,
	).Slice()
	if err != nil {
		return false, 0, time.Now(), err
	}

	allowed := result[0].(int64) == 1
	remaining := int(result[1].(int64))

	// Convert reset nanoseconds back to time.Time
	resetNs := result[2].(int64)
	resetAt := time.Unix(0, resetNs)

	// Cap remaining to limit (safety)
	remaining = int(math.Min(float64(remaining), float64(limit)))

	return allowed, remaining, resetAt, nil
}
