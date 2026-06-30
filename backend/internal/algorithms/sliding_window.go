// Package algorithms — Sliding Window Counter implementation.
//
// The Sliding Window Counter gives precise request counting over a rolling time
// window. Unlike Fixed Window (which resets at hard boundaries), this algorithm
// tracks the exact timestamp of each request in a Redis Sorted Set (ZSET).
//
// Redis data model (ZSET at key "sw:{key}"):
//   score  — unix timestamp in milliseconds of the request
//   member — unique request ID (timestamp:random) to avoid ZSET collisions
//
// On each call the Lua script atomically:
//   1. Removes entries older than (now - window)
//   2. Counts current entries
//   3. Adds a new entry only if count < limit
//   4. Sets key TTL to window duration
//
// All steps run atomically inside Lua to prevent race conditions.
package algorithms

import (
	"context"
	"fmt"
	"math/rand"
	"time"

	"github.com/redis/go-redis/v9"
)

// slidingWindowLua is the atomic Lua script for the sliding window algorithm.
//
// KEYS[1]  — Redis ZSET key (e.g., "sw:apikey123:127.0.0.1")
// ARGV[1]  — current unix time in milliseconds
// ARGV[2]  — window size in milliseconds
// ARGV[3]  — request limit (max allowed in window)
// ARGV[4]  — unique member string for this request
// ARGV[5]  — TTL in seconds
//
// Returns: {allowed (0|1), remaining, reset_unix_ms}
const slidingWindowLua = `
local key        = KEYS[1]
local now_ms     = tonumber(ARGV[1])
local window_ms  = tonumber(ARGV[2])
local limit      = tonumber(ARGV[3])
local member     = ARGV[4]
local ttl        = tonumber(ARGV[5])

-- Remove entries that have slid out of the window
local cutoff = now_ms - window_ms
redis.call("ZREMRANGEBYSCORE", key, "-inf", cutoff)

-- Count current requests in the window
local count = redis.call("ZCARD", key)

local allowed   = 0
local remaining = limit - count

if count < limit then
    -- Add this request to the window
    redis.call("ZADD", key, now_ms, member)
    allowed   = 1
    remaining = limit - count - 1
end

-- Refresh TTL so key doesn't expire while window is active
redis.call("EXPIRE", key, ttl)

-- reset_ms: when the oldest entry in the window will expire
local oldest = redis.call("ZRANGE", key, 0, 0, "WITHSCORES")
local reset_ms = now_ms + window_ms
if #oldest >= 2 then
    reset_ms = tonumber(oldest[2]) + window_ms
end

if remaining < 0 then remaining = 0 end

return {allowed, remaining, reset_ms}
`

// SlidingWindow implements the RateLimiter interface using a sliding window
// counter stored atomically in Redis as a sorted set.
type SlidingWindow struct {
	rdb *redis.Client
}

// NewSlidingWindow creates a new SlidingWindow rate limiter backed by Redis.
func NewSlidingWindow(rdb *redis.Client) *SlidingWindow {
	return &SlidingWindow{rdb: rdb}
}

// Name returns the algorithm identifier.
func (sw *SlidingWindow) Name() string {
	return "sliding_window"
}

// Allow checks whether a request should be permitted using the sliding window
// counter algorithm. It runs a single atomic Lua script against Redis.
func (sw *SlidingWindow) Allow(ctx context.Context, key string, limit int, window time.Duration) (bool, int, time.Time, error) {
	redisKey := "sw:" + key
	nowMs := time.Now().UnixMilli()
	windowMs := window.Milliseconds()

	// Unique member prevents ZSET score collisions for concurrent requests
	// at the same millisecond. rand.Int63() is fast and sufficient here.
	member := fmt.Sprintf("%d:%d", nowMs, rand.Int63())

	// TTL slightly larger than window to ensure state persists for the full window
	ttlSecs := int(window.Seconds()) + 5

	result, err := sw.rdb.Eval(ctx, slidingWindowLua, []string{redisKey},
		nowMs, windowMs, limit, member, ttlSecs,
	).Slice()
	if err != nil {
		return false, 0, time.Now(), err
	}

	allowed := result[0].(int64) == 1
	remaining := int(result[1].(int64))
	resetMs := result[2].(int64)
	resetAt := time.UnixMilli(resetMs)

	return allowed, remaining, resetAt, nil
}
