// Package models defines all shared data structures used throughout
// the Rate Limiter as a Service application.
package models

import "time"

// Algorithm represents the type of rate limiting algorithm to use.
type Algorithm string

const (
	// AlgorithmTokenBucket uses a token bucket for smooth burst handling.
	AlgorithmTokenBucket Algorithm = "token_bucket"
	// AlgorithmSlidingWindow uses a sliding window counter for precise limits.
	AlgorithmSlidingWindow Algorithm = "sliding_window"
)

// RateLimitConfig holds the rate limiting parameters for an API key.
type RateLimitConfig struct {
	Algorithm  Algorithm `json:"algorithm" db:"algorithm"`
	Limit      int       `json:"limit" db:"limit_count"`       // max requests per window
	WindowSecs int       `json:"window_secs" db:"window_secs"` // window size in seconds
}

// APIKey represents a managed API key with its rate limit configuration.
type APIKey struct {
	ID          string          `json:"id" db:"id"`
	Key         string          `json:"key" db:"key"`
	Name        string          `json:"name" db:"name"`
	Description string          `json:"description" db:"description"`
	Config      RateLimitConfig `json:"config"`
	Enabled     bool            `json:"enabled" db:"enabled"`
	CreatedAt   time.Time       `json:"created_at" db:"created_at"`
	UpdatedAt   time.Time       `json:"updated_at" db:"updated_at"`
}

// RequestLog records a single rate-limited request for analytics.
type RequestLog struct {
	ID        int64     `json:"id" db:"id"`
	APIKeyID  string    `json:"api_key_id" db:"api_key_id"`
	IPAddress string    `json:"ip_address" db:"ip_address"`
	Allowed   bool      `json:"allowed" db:"allowed"`
	Remaining int       `json:"remaining" db:"remaining"`
	ResetAt   time.Time `json:"reset_at" db:"reset_at"`
	CreatedAt time.Time `json:"created_at" db:"created_at"`
}

// CheckRequest is the payload for POST /api/check.
type CheckRequest struct {
	APIKey    string `json:"api_key" binding:"required"`
	IPAddress string `json:"ip_address"`
}

// CheckResponse is returned from POST /api/check.
type CheckResponse struct {
	Allowed   bool      `json:"allowed"`
	Remaining int       `json:"remaining"`
	ResetAt   time.Time `json:"reset_at"`
	Message   string    `json:"message,omitempty"`
}

// StatsPoint is a single time-series data point for analytics.
type StatsPoint struct {
	Timestamp time.Time `json:"timestamp"`
	Allowed   int64     `json:"allowed"`
	Blocked   int64     `json:"blocked"`
}

// StatsResponse is returned from GET /api/stats/:keyId.
type StatsResponse struct {
	APIKeyID      string       `json:"api_key_id"`
	TotalAllowed  int64        `json:"total_allowed"`
	TotalBlocked  int64        `json:"total_blocked"`
	TokensLeft    float64      `json:"tokens_left"`    // for token bucket
	WindowCount   int64        `json:"window_count"`   // for sliding window
	Series        []StatsPoint `json:"series"`
	LastUpdatedAt time.Time    `json:"last_updated_at"`
}

// CreateKeyRequest is the payload for POST /api/keys.
type CreateKeyRequest struct {
	Name        string          `json:"name" binding:"required"`
	Description string          `json:"description"`
	Config      RateLimitConfig `json:"config" binding:"required"`
}

// UpdateKeyRequest is the payload for PUT /api/keys/:id.
type UpdateKeyRequest struct {
	Name        string          `json:"name"`
	Description string          `json:"description"`
	Config      RateLimitConfig `json:"config"`
	Enabled     *bool           `json:"enabled"`
}

// ErrorResponse is a standard error envelope.
type ErrorResponse struct {
	Error   string `json:"error"`
	Details string `json:"details,omitempty"`
}
