// Package db — Redis client and rate limiter algorithm factory.
//
// NewRedis creates a go-redis client from the REDIS_URL environment variable.
// NewRateLimiter is the algorithm factory — it maps an Algorithm name to the
// correct RateLimiter implementation. Adding a new algorithm requires only
// a new case here and an implementation in algorithms/.
package db

import (
	"context"
	"fmt"
	"os"

	"github.com/prajyotdev/rate-limiter/internal/algorithms"
	"github.com/prajyotdev/rate-limiter/internal/models"
	"github.com/redis/go-redis/v9"
)

// NewRedis creates and validates a Redis client from the REDIS_URL env var.
// Expected format: redis://:password@host:port/db
func NewRedis(ctx context.Context) (*redis.Client, error) {
	redisURL := os.Getenv("REDIS_URL")
	if redisURL == "" {
		return nil, fmt.Errorf("REDIS_URL environment variable is not set")
	}

	opts, err := redis.ParseURL(redisURL)
	if err != nil {
		return nil, fmt.Errorf("parsing REDIS_URL: %w", err)
	}

	// Pool settings for high-concurrency rate limit checks
	opts.PoolSize = 20
	opts.MinIdleConns = 5

	client := redis.NewClient(opts)

	// Validate connectivity
	if _, err := client.Ping(ctx).Result(); err != nil {
		return nil, fmt.Errorf("pinging Redis: %w", err)
	}

	return client, nil
}

// NewRateLimiter is the algorithm factory.
// It returns the correct RateLimiter implementation for the given algorithm.
//
// To add a new algorithm:
//  1. Implement algorithms.RateLimiter in a new file under internal/algorithms/
//  2. Add a case below — no other changes needed
func NewRateLimiter(algo models.Algorithm, rdb *redis.Client) (algorithms.RateLimiter, error) {
	switch algo {
	case models.AlgorithmTokenBucket:
		return algorithms.NewTokenBucket(rdb), nil
	case models.AlgorithmSlidingWindow:
		return algorithms.NewSlidingWindow(rdb), nil
	default:
		return nil, fmt.Errorf("unknown algorithm: %q (supported: token_bucket, sliding_window)", algo)
	}
}
