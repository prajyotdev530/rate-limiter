// Package algorithms defines the common interface for all rate limiting
// algorithms and provides pluggable implementations. To add a new algorithm
// (e.g., Leaky Bucket, Fixed Window), implement the RateLimiter interface
// in a new file without modifying any existing code.
package algorithms

import (
	"context"
	"time"
)

// RateLimiter is the common interface every rate limiting algorithm must satisfy.
// Middleware and handlers depend only on this interface — never on a concrete type.
//
// Adding a new algorithm:
//  1. Create a new file (e.g., leaky_bucket.go) in this package.
//  2. Implement Allow() using Redis Lua scripts for atomicity.
//  3. Register it in db/redis.go NewRateLimiter factory.
type RateLimiter interface {
	// Allow checks whether a request identified by key should be permitted.
	//
	// Parameters:
	//   ctx    — request context (used for Redis calls)
	//   key    — unique identifier, typically "apiKeyID:clientIP"
	//   limit  — maximum number of requests allowed in the window
	//   window — duration of the rate limit window
	//
	// Returns:
	//   allowed   — true if the request is permitted
	//   remaining — number of requests left in the current window
	//   resetAt   — when the current window/bucket resets
	//   err       — non-nil if the check could not be performed (Redis error, etc.)
	Allow(ctx context.Context, key string, limit int, window time.Duration) (allowed bool, remaining int, resetAt time.Time, err error)

	// Name returns the algorithm identifier (e.g., "token_bucket").
	// Used for logging and metrics.
	Name() string
}
