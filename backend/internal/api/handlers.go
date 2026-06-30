// Package api provides all HTTP handlers for the Rate Limiter service.
//
// Handler dependencies are injected via the Handler struct to keep code testable
// and avoid global state. All handlers follow the same pattern:
//  1. Bind/validate input
//  2. Call domain logic (DB or rate limiter)
//  3. Return JSON response with appropriate HTTP status
package api

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"log"
	"net/http"
	"strconv"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/prajyotdev/rate-limiter/internal/db"
	"github.com/prajyotdev/rate-limiter/internal/models"
	"github.com/redis/go-redis/v9"
)

// Handler holds all dependencies needed by the HTTP handlers.
type Handler struct {
	pg  *db.Postgres
	rdb *redis.Client
}

// NewHandler constructs a Handler with its dependencies.
func NewHandler(pg *db.Postgres, rdb *redis.Client) *Handler {
	return &Handler{pg: pg, rdb: rdb}
}

// ─── API Key Handlers ─────────────────────────────────────────────────────────

// CreateKey handles POST /api/keys.
// Generates a cryptographically random API key and persists it with its config.
func (h *Handler) CreateKey(c *gin.Context) {
	var req models.CreateKeyRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, models.ErrorResponse{Error: "invalid request", Details: err.Error()})
		return
	}

	// Validate algorithm
	if req.Config.Algorithm != models.AlgorithmTokenBucket && req.Config.Algorithm != models.AlgorithmSlidingWindow {
		req.Config.Algorithm = models.AlgorithmTokenBucket // safe default
	}
	if req.Config.Limit <= 0 {
		req.Config.Limit = 100
	}
	if req.Config.WindowSecs <= 0 {
		req.Config.WindowSecs = 60
	}

	// Generate a secure API key: "rl_" prefix + 32 random hex bytes
	rawKey, err := generateAPIKey()
	if err != nil {
		c.JSON(http.StatusInternalServerError, models.ErrorResponse{Error: "failed to generate key"})
		return
	}

	apiKey := models.APIKey{
		ID:          uuid.New().String(),
		Key:         rawKey,
		Name:        req.Name,
		Description: req.Description,
		Config:      req.Config,
		Enabled:     true,
	}

	created, err := h.pg.CreateAPIKey(c.Request.Context(), apiKey)
	if err != nil {
		c.JSON(http.StatusInternalServerError, models.ErrorResponse{Error: "failed to create key", Details: err.Error()})
		return
	}

	c.JSON(http.StatusCreated, created)
}

// ListKeys handles GET /api/keys.
func (h *Handler) ListKeys(c *gin.Context) {
	keys, err := h.pg.ListAPIKeys(c.Request.Context())
	if err != nil {
		c.JSON(http.StatusInternalServerError, models.ErrorResponse{Error: "failed to list keys"})
		return
	}

	// Return empty array instead of null
	if keys == nil {
		keys = []models.APIKey{}
	}
	c.JSON(http.StatusOK, keys)
}

// DeleteKey handles DELETE /api/keys/:id.
func (h *Handler) DeleteKey(c *gin.Context) {
	id := c.Param("id")
	if id == "" {
		c.JSON(http.StatusBadRequest, models.ErrorResponse{Error: "id is required"})
		return
	}

	if err := h.pg.DeleteAPIKey(c.Request.Context(), id); err != nil {
		c.JSON(http.StatusInternalServerError, models.ErrorResponse{Error: "failed to delete key"})
		return
	}

	// Clean up Redis state for this key
	go h.cleanupRedisForKey(id)

	c.JSON(http.StatusOK, gin.H{"message": "key deleted"})
}

// UpdateKey handles PUT /api/keys/:id.
func (h *Handler) UpdateKey(c *gin.Context) {
	id := c.Param("id")
	var req models.UpdateKeyRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, models.ErrorResponse{Error: "invalid request", Details: err.Error()})
		return
	}

	updated, err := h.pg.UpdateAPIKey(c.Request.Context(), id, req)
	if err != nil {
		c.JSON(http.StatusInternalServerError, models.ErrorResponse{Error: "failed to update key", Details: err.Error()})
		return
	}

	c.JSON(http.StatusOK, updated)
}

// ─── Core Rate Check Handler ──────────────────────────────────────────────────

// CheckRate handles POST /api/check.
// This is the core endpoint called from client backends or middleware.
// It performs the rate limit check using the configured algorithm and
// asynchronously logs the result to PostgreSQL.
//
// Expected latency: < 5ms (Redis round-trip only; DB write is non-blocking)
func (h *Handler) CheckRate(c *gin.Context) {
	var req models.CheckRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, models.ErrorResponse{Error: "invalid request", Details: err.Error()})
		return
	}

	// If IP not provided in body, fall back to request IP
	if req.IPAddress == "" {
		req.IPAddress = c.ClientIP()
	}

	// Lookup API key configuration
	apiKey, err := h.pg.GetAPIKeyByKey(c.Request.Context(), req.APIKey)
	if err != nil {
		c.JSON(http.StatusUnauthorized, models.ErrorResponse{Error: "invalid API key"})
		return
	}

	if !apiKey.Enabled {
		c.JSON(http.StatusForbidden, models.ErrorResponse{Error: "API key is disabled"})
		return
	}

	// Instantiate the configured algorithm
	limiter, err := db.NewRateLimiter(apiKey.Config.Algorithm, h.rdb)
	if err != nil {
		c.JSON(http.StatusInternalServerError, models.ErrorResponse{Error: "unsupported algorithm"})
		return
	}

	// Rate limit key: per-API-key (not per-IP) for SaaS-style limiting
	// Use "apiKeyID" as the bucket key so all IPs share the same quota
	rateKey := fmt.Sprintf("%s", apiKey.ID)
	window := time.Duration(apiKey.Config.WindowSecs) * time.Second

	allowed, remaining, resetAt, err := limiter.Allow(c.Request.Context(), rateKey, apiKey.Config.Limit, window)
	if err != nil {
		log.Printf("rate check error for key %s: %v", apiKey.ID, err)
		c.JSON(http.StatusInternalServerError, models.ErrorResponse{Error: "rate limit check failed"})
		return
	}

	// Enrich response headers (RFC 6585 / de-facto standard)
	c.Header("X-RateLimit-Limit", strconv.Itoa(apiKey.Config.Limit))
	c.Header("X-RateLimit-Remaining", strconv.Itoa(remaining))
	c.Header("X-RateLimit-Reset", strconv.FormatInt(resetAt.Unix(), 10))
	c.Header("X-RateLimit-Algorithm", string(apiKey.Config.Algorithm))

	// Async log write — does NOT block the response path
	go h.logRequest(apiKey.ID, req.IPAddress, allowed, remaining, resetAt)

	if !allowed {
		retryAfter := int(time.Until(resetAt).Seconds())
		if retryAfter < 0 {
			retryAfter = 0
		}
		c.Header("Retry-After", strconv.Itoa(retryAfter))
		c.JSON(http.StatusTooManyRequests, models.CheckResponse{
			Allowed:   false,
			Remaining: 0,
			ResetAt:   resetAt,
			Message:   fmt.Sprintf("Rate limit exceeded. Try again in %ds", retryAfter),
		})
		return
	}

	c.JSON(http.StatusOK, models.CheckResponse{
		Allowed:   true,
		Remaining: remaining,
		ResetAt:   resetAt,
	})
}

// ─── Analytics Handlers ───────────────────────────────────────────────────────

// GetStats handles GET /api/stats/:keyId.
// Returns aggregate counts, time-series data, and live Redis state.
func (h *Handler) GetStats(c *gin.Context) {
	keyID := c.Param("keyId")
	if keyID == "" {
		c.JSON(http.StatusBadRequest, models.ErrorResponse{Error: "keyId is required"})
		return
	}

	stats, err := h.pg.GetStats(c.Request.Context(), keyID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, models.ErrorResponse{Error: "failed to get stats", Details: err.Error()})
		return
	}

	// Enrich with live Redis state (token bucket tokens remaining)
	apiKey, err := h.pg.GetAPIKeyByID(c.Request.Context(), keyID)
	if err == nil {
		stats.TokensLeft = h.getTokensFromRedis(c.Request.Context(), apiKey)
		stats.WindowCount = h.getWindowCountFromRedis(c.Request.Context(), apiKey)
	}

	c.JSON(http.StatusOK, stats)
}

// GetLogs handles GET /api/logs.
// Supports optional query params: ?key_id=...&limit=...
func (h *Handler) GetLogs(c *gin.Context) {
	keyID := c.Query("key_id")
	limitStr := c.DefaultQuery("limit", "100")
	limit, err := strconv.Atoi(limitStr)
	if err != nil || limit <= 0 {
		limit = 100
	}

	logs, err := h.pg.GetLogs(c.Request.Context(), keyID, limit)
	if err != nil {
		c.JSON(http.StatusInternalServerError, models.ErrorResponse{Error: "failed to get logs"})
		return
	}

	if logs == nil {
		logs = []models.RequestLog{}
	}
	c.JSON(http.StatusOK, logs)
}

// ─── Health Check ─────────────────────────────────────────────────────────────

// HealthCheck handles GET /health.
func (h *Handler) HealthCheck(c *gin.Context) {
	c.JSON(http.StatusOK, gin.H{
		"status":    "ok",
		"timestamp": time.Now().UTC(),
	})
}

// ─── Private Helpers ──────────────────────────────────────────────────────────

// generateAPIKey produces a cryptographically random API key string.
func generateAPIKey() (string, error) {
	b := make([]byte, 24)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return "rl_" + hex.EncodeToString(b), nil
}

// logRequest writes a request log entry asynchronously.
// Uses a background context so it doesn't inherit the request's cancellation.
func (h *Handler) logRequest(apiKeyID, ip string, allowed bool, remaining int, resetAt time.Time) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	if err := h.pg.InsertLog(ctx, models.RequestLog{
		APIKeyID:  apiKeyID,
		IPAddress: ip,
		Allowed:   allowed,
		Remaining: remaining,
		ResetAt:   resetAt,
	}); err != nil {
		log.Printf("failed to insert request log: %v", err)
	}
}

// cleanupRedisForKey removes all Redis state associated with an API key.
func (h *Handler) cleanupRedisForKey(apiKeyID string) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	patterns := []string{
		fmt.Sprintf("tb:%s*", apiKeyID),
		fmt.Sprintf("sw:%s*", apiKeyID),
	}
	for _, pattern := range patterns {
		keys, err := h.rdb.Keys(ctx, pattern).Result()
		if err != nil {
			continue
		}
		if len(keys) > 0 {
			h.rdb.Del(ctx, keys...)
		}
	}
}

// getTokensFromRedis reads the current token count from Redis for a token bucket key.
func (h *Handler) getTokensFromRedis(ctx context.Context, apiKey models.APIKey) float64 {
	if apiKey.Config.Algorithm != models.AlgorithmTokenBucket {
		return 0
	}
	val, err := h.rdb.HGet(ctx, fmt.Sprintf("tb:%s", apiKey.ID), "tokens").Float64()
	if err != nil {
		return float64(apiKey.Config.Limit) // assume full bucket if no state
	}
	return val
}

// getWindowCountFromRedis reads the current count from a sliding window ZSET.
func (h *Handler) getWindowCountFromRedis(ctx context.Context, apiKey models.APIKey) int64 {
	if apiKey.Config.Algorithm != models.AlgorithmSlidingWindow {
		return 0
	}
	window := time.Duration(apiKey.Config.WindowSecs) * time.Second
	cutoff := time.Now().Add(-window).UnixMilli()

	// Count only entries within the current window
	count, err := h.rdb.ZCount(ctx,
		fmt.Sprintf("sw:%s", apiKey.ID),
		strconv.FormatInt(cutoff, 10),
		"+inf",
	).Result()
	if err != nil {
		return 0
	}
	return count
}
