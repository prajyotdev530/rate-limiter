// Package api — reusable rate limiting middleware.
//
// RateLimitMiddleware reads X-API-Key from the request header, calls the core
// rate limit check logic, sets standard response headers, and either passes
// the request through or returns 429 Too Many Requests.
//
// Usage — apply to a Gin route group:
//
//	protected := router.Group("/protected")
//	protected.Use(api.RateLimitMiddleware(handler))
//	protected.GET("/resource", myHandler)
package api

import (
	"fmt"
	"net/http"
	"strconv"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/prajyotdev/rate-limiter/internal/db"
	"github.com/prajyotdev/rate-limiter/internal/models"
)

// RateLimitMiddleware returns a Gin middleware function that enforces rate limits.
// It uses the same Handler dependencies (Postgres + Redis) as the HTTP handlers.
//
// The middleware:
//  1. Reads X-API-Key header
//  2. Fetches key config from PostgreSQL (hot-path — consider caching for high throughput)
//  3. Runs the configured algorithm against Redis (< 1ms)
//  4. Sets X-RateLimit-* response headers
//  5. Passes through or returns 429 with Retry-After
func RateLimitMiddleware(h *Handler) gin.HandlerFunc {
	return func(c *gin.Context) {
		apiKeyStr := c.GetHeader("X-API-Key")
		if apiKeyStr == "" {
			c.AbortWithStatusJSON(http.StatusUnauthorized, models.ErrorResponse{
				Error: "X-API-Key header is required",
			})
			return
		}

		// Fetch key config
		apiKey, err := h.pg.GetAPIKeyByKey(c.Request.Context(), apiKeyStr)
		if err != nil {
			c.AbortWithStatusJSON(http.StatusUnauthorized, models.ErrorResponse{
				Error: "invalid or unknown API key",
			})
			return
		}

		if !apiKey.Enabled {
			c.AbortWithStatusJSON(http.StatusForbidden, models.ErrorResponse{
				Error: "API key is disabled",
			})
			return
		}

		// Get the rate limiter for this key's algorithm
		limiter, err := db.NewRateLimiter(apiKey.Config.Algorithm, h.rdb)
		if err != nil {
			c.AbortWithStatusJSON(http.StatusInternalServerError, models.ErrorResponse{
				Error: "unsupported rate limit algorithm",
			})
			return
		}

		rateKey := fmt.Sprintf("%s", apiKey.ID)
		window := time.Duration(apiKey.Config.WindowSecs) * time.Second

		allowed, remaining, resetAt, err := limiter.Allow(c.Request.Context(), rateKey, apiKey.Config.Limit, window)
		if err != nil {
			// On Redis failure, fail open (allow) to avoid blocking legitimate traffic
			// In production, consider a circuit-breaker pattern here.
			c.Next()
			return
		}

		// Set standard rate limit response headers
		c.Header("X-RateLimit-Limit", strconv.Itoa(apiKey.Config.Limit))
		c.Header("X-RateLimit-Remaining", strconv.Itoa(remaining))
		c.Header("X-RateLimit-Reset", strconv.FormatInt(resetAt.Unix(), 10))
		c.Header("X-RateLimit-Algorithm", string(apiKey.Config.Algorithm))

		// Async log (non-blocking)
		go h.logRequest(apiKey.ID, c.ClientIP(), allowed, remaining, resetAt)

		if !allowed {
			retryAfter := int(time.Until(resetAt).Seconds())
			if retryAfter < 0 {
				retryAfter = 0
			}
			c.Header("Retry-After", strconv.Itoa(retryAfter))
			c.AbortWithStatusJSON(http.StatusTooManyRequests, models.CheckResponse{
				Allowed:   false,
				Remaining: 0,
				ResetAt:   resetAt,
				Message:   fmt.Sprintf("Rate limit exceeded. Retry after %ds", retryAfter),
			})
			return
		}

		c.Next()
	}
}
