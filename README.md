# Rate Limiter as a Service (RLaaS)

A production-grade, distributed rate limiting service with pluggable algorithms, real-time analytics, and a dark-themed dashboard.

## Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                        Client Application                        │
│           POST /api/check { api_key, ip_address }               │
└──────────────────────────┬──────────────────────────────────────┘
                           │
                           ▼
┌─────────────────────────────────────────────────────────────────┐
│                    Go Backend (Gin) :8080                        │
│                                                                  │
│  ┌──────────────┐   ┌────────────────────────────────────────┐  │
│  │  Middleware  │   │           Rate Check Handler           │  │
│  │ X-API-Key    │──▶│  1. Fetch key config (PostgreSQL)      │  │
│  │ header auth  │   │  2. Run algorithm Lua script (Redis)   │  │
│  └──────────────┘   │  3. Set X-RateLimit-* headers          │  │
│                     │  4. Return 200 or 429 + Retry-After    │  │
│                     │  5. Async log to PostgreSQL            │  │
│                     └────────────────────────────────────────┘  │
└──────────────┬────────────────────────────┬─────────────────────┘
               │                            │
               ▼                            ▼
  ┌────────────────────┐      ┌─────────────────────────┐
  │   Redis :6379       │      │   PostgreSQL :5432       │
  │                    │      │                          │
  │  Token Bucket:     │      │  api_keys table          │
  │  HASH {tokens,     │      │  request_logs table      │
  │  last_refill}      │      │  (time-series stats)     │
  │                    │      │                          │
  │  Sliding Window:   │      │                          │
  │  ZSET of timestamps│      │                          │
  └────────────────────┘      └─────────────────────────┘

  ┌─────────────────────────────────────────────────────┐
  │              Next.js Dashboard :3000                │
  │  • Live stats chart (polls /api/stats every 1s)     │
  │  • API key management (create/edit/delete/toggle)   │
  │  • Request logs with block rate stats               │
  └─────────────────────────────────────────────────────┘
```

## Quick Start

### Prerequisites
- [Docker](https://docs.docker.com/get-docker/) + [Docker Compose](https://docs.docker.com/compose/install/) (v2+)

### Run with Docker Compose

```bash
# 1. Clone and enter the project
git clone <repo-url>
cd rate-limiter

# 2. Copy environment variables
cp .env.example .env

# 3. Build and start all services
docker compose up --build

# Services will be available at:
# - Dashboard:  http://localhost:3000
# - Backend API: http://localhost:8080
# - Redis:       localhost:6379
# - PostgreSQL:  localhost:5432
```

### Stop
```bash
docker compose down -v   # -v removes volumes (wipes data)
docker compose down      # keeps data
```

## Run Locally (without Docker)

### Backend

```bash
cd backend

# Install Go 1.22+
go mod download

# Set environment variables
export DATABASE_URL="postgres://ratelimiter:ratelimiter_secret@localhost:5432/ratelimiter?sslmode=disable"
export REDIS_URL="redis://:redis_secret@localhost:6379/0"
export PORT=8080

go run ./cmd/server
```

### Frontend

```bash
cd frontend
npm install

# Set backend URL
echo "NEXT_PUBLIC_API_URL=http://localhost:8080" > .env.local

npm run dev
# Open http://localhost:3000
```

## API Reference

### API Key Management

| Method | Endpoint | Description |
|--------|----------|-------------|
| `POST` | `/api/keys` | Create a new API key |
| `GET` | `/api/keys` | List all API keys |
| `PUT` | `/api/keys/:id` | Update key config / enable-disable |
| `DELETE` | `/api/keys/:id` | Delete an API key |

#### Create Key Example
```bash
curl -X POST http://localhost:8080/api/keys \
  -H "Content-Type: application/json" \
  -d '{
    "name": "My App",
    "description": "Production API key",
    "config": {
      "algorithm": "token_bucket",
      "limit": 100,
      "window_secs": 60
    }
  }'
```

### Core Rate Check

```
POST /api/check
```

Called from your application's backend (not directly from end users).

```bash
curl -X POST http://localhost:8080/api/check \
  -H "Content-Type: application/json" \
  -d '{
    "api_key": "rl_...",
    "ip_address": "203.0.113.1"
  }'
```

**Response (200 — allowed):**
```json
{
  "allowed": true,
  "remaining": 42,
  "reset_at": "2024-01-01T12:01:00Z"
}
```

**Response (429 — rate limited):**
```json
{
  "allowed": false,
  "remaining": 0,
  "reset_at": "2024-01-01T12:01:00Z",
  "message": "Rate limit exceeded. Try again in 15s"
}
```

**Response Headers:**
```
X-RateLimit-Limit: 100
X-RateLimit-Remaining: 42
X-RateLimit-Reset: 1704110460
X-RateLimit-Algorithm: token_bucket
Retry-After: 15   (only on 429)
```

### Middleware Usage (Go)

To protect your own Gin routes using the reusable middleware:

```go
import "github.com/prajyotdev/rate-limiter/internal/api"

h := api.NewHandler(pg, rdb)

protected := router.Group("/my-api")
protected.Use(api.RateLimitMiddleware(h))
protected.GET("/resource", myHandler)
```

### Analytics

```bash
# Get live stats for a key
curl http://localhost:8080/api/stats/<key-id>

# Get recent request logs
curl "http://localhost:8080/api/logs?key_id=<key-id>&limit=100"
```

## Rate Limiting Algorithms

### Token Bucket
- Requests consume tokens from a bucket
- Tokens refill at a steady rate (limit / window)
- **Burst-friendly**: unused tokens accumulate up to `limit`
- Ideal for: APIs that should handle traffic spikes gracefully

### Sliding Window Counter
- Uses a Redis sorted set of request timestamps
- Counts all requests within the last `window` seconds
- **Precise**: no burst allowance — hard cap at `limit`
- Ideal for: strict per-second or per-minute quotas

### Adding a New Algorithm

1. Create `backend/internal/algorithms/my_algo.go`:
```go
type MyAlgo struct { rdb *redis.Client }

func (m *MyAlgo) Name() string { return "my_algo" }

func (m *MyAlgo) Allow(ctx context.Context, key string, limit int, window time.Duration) (bool, int, time.Time, error) {
    // Implement using Lua script for atomicity
}
```

2. Register in `backend/internal/db/redis.go`:
```go
case models.Algorithm("my_algo"):
    return algorithms.NewMyAlgo(rdb), nil
```

No other changes needed — the interface handles the rest.

## Project Structure

```
rate-limiter/
├── backend/
│   ├── cmd/server/main.go           # Entry point
│   ├── internal/
│   │   ├── algorithms/
│   │   │   ├── interface.go         # RateLimiter interface
│   │   │   ├── token_bucket.go      # Token bucket (Lua atomic)
│   │   │   └── sliding_window.go    # Sliding window (Lua atomic)
│   │   ├── api/
│   │   │   ├── handlers.go          # HTTP handlers
│   │   │   └── middleware.go        # Reusable middleware
│   │   ├── db/
│   │   │   ├── postgres.go          # Schema + CRUD
│   │   │   └── redis.go             # Client + algorithm factory
│   │   └── models/types.go          # Shared structs
│   ├── Dockerfile
│   └── go.mod
├── frontend/
│   ├── app/
│   │   ├── page.tsx                 # Dashboard
│   │   ├── keys/page.tsx            # Key management
│   │   └── logs/page.tsx            # Request logs
│   ├── components/
│   │   ├── Navbar.tsx
│   │   ├── StatsChart.tsx           # Live Recharts chart
│   │   ├── KeyTable.tsx             # Key list with actions
│   │   └── LogTable.tsx             # Log table
│   ├── lib/api.ts                   # Typed API client
│   └── Dockerfile
├── docker-compose.yml
├── .env.example
└── README.md
```

## Performance

- All rate limit checks complete in **< 5ms** (single Redis Lua script round-trip)
- Log writes are **async** via goroutines — never block the response path
- Redis uses atomic Lua scripts to prevent race conditions under concurrent load
- Connection pools: 20 PostgreSQL conns, 20 Redis conns

## Tech Stack

| Layer | Technology |
|-------|------------|
| Backend | Go 1.22, Gin, goroutines |
| Rate State | Redis 7 (atomic Lua scripts) |
| Persistence | PostgreSQL 16 (pgx/v5) |
| Frontend | Next.js 14, TypeScript, Tailwind CSS |
| Charts | Recharts |
| Deployment | Docker + Docker Compose |
