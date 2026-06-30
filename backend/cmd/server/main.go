// main.go — Rate Limiter as a Service entry point.
//
// Startup sequence:
//  1. Load environment variables from .env (or OS env in Docker)
//  2. Connect to PostgreSQL (initialise schema on first run)
//  3. Connect to Redis
//  4. Configure Gin router with CORS and all routes
//  5. Start HTTP server
package main

import (
	"context"
	"log"
	"os"
	"time"

	"github.com/gin-contrib/cors"
	"github.com/gin-gonic/gin"
	"github.com/joho/godotenv"
	"github.com/prajyotdev/rate-limiter/internal/api"
	"github.com/prajyotdev/rate-limiter/internal/db"
)

func main() {
	// Load .env file if present (ignored in Docker where env is injected)
	if err := godotenv.Load(); err != nil {
		log.Println("No .env file found, using OS environment variables")
	}

	ctx := context.Background()

	// ── PostgreSQL ────────────────────────────────────────────────────────────
	pg, err := db.NewPostgres(ctx)
	if err != nil {
		log.Fatalf("Failed to connect to PostgreSQL: %v", err)
	}
	defer pg.Close()
	log.Println("✓ PostgreSQL connected")

	// ── Redis ─────────────────────────────────────────────────────────────────
	rdb, err := db.NewRedis(ctx)
	if err != nil {
		log.Fatalf("Failed to connect to Redis: %v", err)
	}
	defer rdb.Close()
	log.Println("✓ Redis connected")

	// ── Gin Router ────────────────────────────────────────────────────────────
	if os.Getenv("GIN_MODE") == "release" {
		gin.SetMode(gin.ReleaseMode)
	}

	router := gin.Default()

	// CORS — allows the Next.js frontend on port 3000 to call the backend
	router.Use(cors.New(cors.Config{
		AllowOrigins: []string{
			"http://localhost:3000",
			"http://127.0.0.1:3000",
			os.Getenv("FRONTEND_URL"), // set in production
		},
		AllowMethods:     []string{"GET", "POST", "PUT", "DELETE", "OPTIONS"},
		AllowHeaders:     []string{"Origin", "Content-Type", "Authorization", "X-API-Key"},
		ExposeHeaders:    []string{"X-RateLimit-Limit", "X-RateLimit-Remaining", "X-RateLimit-Reset", "X-RateLimit-Algorithm", "Retry-After"},
		AllowCredentials: true,
		MaxAge:           12 * time.Hour,
	}))

	// ── Routes ────────────────────────────────────────────────────────────────
	h := api.NewHandler(pg, rdb)

	router.GET("/health", h.HealthCheck)

	apiGroup := router.Group("/api")
	{
		// API key management
		apiGroup.POST("/keys", h.CreateKey)
		apiGroup.GET("/keys", h.ListKeys)
		apiGroup.DELETE("/keys/:id", h.DeleteKey)
		apiGroup.PUT("/keys/:id", h.UpdateKey)

		// Core rate limit check endpoint (called from client backends)
		apiGroup.POST("/check", h.CheckRate)

		// Analytics
		apiGroup.GET("/stats/:keyId", h.GetStats)
		apiGroup.GET("/logs", h.GetLogs)
	}

	// ── Start Server ──────────────────────────────────────────────────────────
	port := os.Getenv("PORT")
	if port == "" {
		port = "8080"
	}

	log.Printf("🚀 Rate Limiter API running on :%s", port)
	if err := router.Run(":" + port); err != nil {
		log.Fatalf("Failed to start server: %v", err)
	}
}
