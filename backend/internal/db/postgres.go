// Package db provides the PostgreSQL database layer for the Rate Limiter service.
// It manages API key storage, configuration persistence, and request log writes.
package db

import (
	"context"
	"fmt"
	"os"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/prajyotdev/rate-limiter/internal/models"
)

// Postgres wraps a pgxpool.Pool and exposes all database operations.
type Postgres struct {
	pool *pgxpool.Pool
}

// NewPostgres opens a connection pool to PostgreSQL using the DATABASE_URL env var
// and ensures the schema is initialised.
func NewPostgres(ctx context.Context) (*Postgres, error) {
	dsn := os.Getenv("DATABASE_URL")
	if dsn == "" {
		return nil, fmt.Errorf("DATABASE_URL environment variable is not set")
	}

	cfg, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		return nil, fmt.Errorf("parsing DATABASE_URL: %w", err)
	}

	// Connection pool settings optimised for concurrent rate limit log writes
	cfg.MaxConns = 20
	cfg.MinConns = 2
	cfg.MaxConnLifetime = 30 * time.Minute
	cfg.MaxConnIdleTime = 5 * time.Minute

	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		return nil, fmt.Errorf("creating pgx pool: %w", err)
	}

	// Verify connectivity
	if err := pool.Ping(ctx); err != nil {
		return nil, fmt.Errorf("pinging PostgreSQL: %w", err)
	}

	pg := &Postgres{pool: pool}
	if err := pg.initSchema(ctx); err != nil {
		return nil, fmt.Errorf("initialising schema: %w", err)
	}

	return pg, nil
}

// Close releases all connections in the pool.
func (pg *Postgres) Close() {
	pg.pool.Close()
}

// initSchema creates tables if they do not exist.
// Uses IF NOT EXISTS so it is safe to call on every startup.
func (pg *Postgres) initSchema(ctx context.Context) error {
	schema := `
	-- API keys with their rate limit configuration
	CREATE TABLE IF NOT EXISTS api_keys (
		id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
		key          TEXT NOT NULL UNIQUE,
		name         TEXT NOT NULL,
		description  TEXT NOT NULL DEFAULT '',
		algorithm    TEXT NOT NULL DEFAULT 'token_bucket',
		limit_count  INTEGER NOT NULL DEFAULT 100,
		window_secs  INTEGER NOT NULL DEFAULT 60,
		enabled      BOOLEAN NOT NULL DEFAULT TRUE,
		created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
		updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
	);

	-- Index for fast key lookup during rate limit checks
	CREATE INDEX IF NOT EXISTS idx_api_keys_key ON api_keys(key);

	-- Request logs for analytics (append-only)
	CREATE TABLE IF NOT EXISTS request_logs (
		id           BIGSERIAL PRIMARY KEY,
		api_key_id   UUID NOT NULL REFERENCES api_keys(id) ON DELETE CASCADE,
		ip_address   TEXT NOT NULL DEFAULT '',
		allowed      BOOLEAN NOT NULL,
		remaining    INTEGER NOT NULL DEFAULT 0,
		reset_at     TIMESTAMPTZ NOT NULL,
		created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
	);

	-- Index for fast stats queries per key
	CREATE INDEX IF NOT EXISTS idx_request_logs_api_key_id ON request_logs(api_key_id);
	CREATE INDEX IF NOT EXISTS idx_request_logs_created_at ON request_logs(created_at DESC);
	`

	_, err := pg.pool.Exec(ctx, schema)
	return err
}

// ─── API Key Operations ───────────────────────────────────────────────────────

// CreateAPIKey inserts a new API key and returns the full record.
func (pg *Postgres) CreateAPIKey(ctx context.Context, key models.APIKey) (models.APIKey, error) {
	query := `
		INSERT INTO api_keys (id, key, name, description, algorithm, limit_count, window_secs, enabled)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
		RETURNING id, key, name, description, algorithm, limit_count, window_secs, enabled, created_at, updated_at
	`
	row := pg.pool.QueryRow(ctx, query,
		key.ID, key.Key, key.Name, key.Description,
		key.Config.Algorithm, key.Config.Limit, key.Config.WindowSecs,
		key.Enabled,
	)
	return scanAPIKey(row)
}

// GetAPIKeyByKey fetches an API key record by its key string (used during rate checks).
func (pg *Postgres) GetAPIKeyByKey(ctx context.Context, keyStr string) (models.APIKey, error) {
	query := `
		SELECT id, key, name, description, algorithm, limit_count, window_secs, enabled, created_at, updated_at
		FROM api_keys WHERE key = $1
	`
	row := pg.pool.QueryRow(ctx, query, keyStr)
	return scanAPIKey(row)
}

// GetAPIKeyByID fetches an API key record by its UUID.
func (pg *Postgres) GetAPIKeyByID(ctx context.Context, id string) (models.APIKey, error) {
	query := `
		SELECT id, key, name, description, algorithm, limit_count, window_secs, enabled, created_at, updated_at
		FROM api_keys WHERE id = $1
	`
	row := pg.pool.QueryRow(ctx, query, id)
	return scanAPIKey(row)
}

// ListAPIKeys returns all API keys ordered by creation time (newest first).
func (pg *Postgres) ListAPIKeys(ctx context.Context) ([]models.APIKey, error) {
	query := `
		SELECT id, key, name, description, algorithm, limit_count, window_secs, enabled, created_at, updated_at
		FROM api_keys ORDER BY created_at DESC
	`
	rows, err := pg.pool.Query(ctx, query)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var keys []models.APIKey
	for rows.Next() {
		key, err := scanAPIKey(rows)
		if err != nil {
			return nil, err
		}
		keys = append(keys, key)
	}
	return keys, rows.Err()
}

// UpdateAPIKey updates mutable fields of an API key and returns the updated record.
func (pg *Postgres) UpdateAPIKey(ctx context.Context, id string, req models.UpdateKeyRequest) (models.APIKey, error) {
	query := `
		UPDATE api_keys SET
			name        = COALESCE(NULLIF($2, ''), name),
			description = COALESCE(NULLIF($3, ''), description),
			algorithm   = CASE WHEN $4 != '' THEN $4 ELSE algorithm END,
			limit_count = CASE WHEN $5 > 0    THEN $5 ELSE limit_count END,
			window_secs = CASE WHEN $6 > 0    THEN $6 ELSE window_secs END,
			enabled     = COALESCE($7, enabled),
			updated_at  = NOW()
		WHERE id = $1
		RETURNING id, key, name, description, algorithm, limit_count, window_secs, enabled, created_at, updated_at
	`
	var enabledVal *bool
	if req.Enabled != nil {
		enabledVal = req.Enabled
	}
	row := pg.pool.QueryRow(ctx, query,
		id,
		req.Name, req.Description,
		string(req.Config.Algorithm), req.Config.Limit, req.Config.WindowSecs,
		enabledVal,
	)
	return scanAPIKey(row)
}

// DeleteAPIKey removes an API key (cascades to request_logs).
func (pg *Postgres) DeleteAPIKey(ctx context.Context, id string) error {
	_, err := pg.pool.Exec(ctx, "DELETE FROM api_keys WHERE id = $1", id)
	return err
}

// ─── Request Log Operations ───────────────────────────────────────────────────

// InsertLog appends a request log entry (called from goroutines, non-blocking path).
func (pg *Postgres) InsertLog(ctx context.Context, log models.RequestLog) error {
	query := `
		INSERT INTO request_logs (api_key_id, ip_address, allowed, remaining, reset_at)
		VALUES ($1, $2, $3, $4, $5)
	`
	_, err := pg.pool.Exec(ctx, query,
		log.APIKeyID, log.IPAddress, log.Allowed, log.Remaining, log.ResetAt,
	)
	return err
}

// GetLogs returns the most recent request logs, optionally filtered by API key ID.
// Limit is capped at 500 to prevent large reads.
func (pg *Postgres) GetLogs(ctx context.Context, apiKeyID string, limit int) ([]models.RequestLog, error) {
	if limit <= 0 || limit > 500 {
		limit = 100
	}

	var (
		rows pgx.Rows
		err  error
	)

	if apiKeyID != "" {
		rows, err = pg.pool.Query(ctx, `
			SELECT id, api_key_id, ip_address, allowed, remaining, reset_at, created_at
			FROM request_logs WHERE api_key_id = $1
			ORDER BY created_at DESC LIMIT $2
		`, apiKeyID, limit)
	} else {
		rows, err = pg.pool.Query(ctx, `
			SELECT id, api_key_id, ip_address, allowed, remaining, reset_at, created_at
			FROM request_logs ORDER BY created_at DESC LIMIT $1
		`, limit)
	}
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var logs []models.RequestLog
	for rows.Next() {
		var l models.RequestLog
		if err := rows.Scan(&l.ID, &l.APIKeyID, &l.IPAddress, &l.Allowed, &l.Remaining, &l.ResetAt, &l.CreatedAt); err != nil {
			return nil, err
		}
		logs = append(logs, l)
	}
	return logs, rows.Err()
}

// GetStats returns aggregate counts and a time-series for a given API key.
// The series is bucketed into 60 one-minute points over the last hour.
func (pg *Postgres) GetStats(ctx context.Context, apiKeyID string) (models.StatsResponse, error) {
	var stats models.StatsResponse
	stats.APIKeyID = apiKeyID
	stats.LastUpdatedAt = time.Now()

	// Total allowed / blocked counts
	err := pg.pool.QueryRow(ctx, `
		SELECT
			COUNT(*) FILTER (WHERE allowed = TRUE),
			COUNT(*) FILTER (WHERE allowed = FALSE)
		FROM request_logs WHERE api_key_id = $1
	`, apiKeyID).Scan(&stats.TotalAllowed, &stats.TotalBlocked)
	if err != nil {
		return stats, err
	}

	// Time-series: 1-minute buckets over the last hour
	rows, err := pg.pool.Query(ctx, `
		SELECT
			date_trunc('minute', created_at) AS bucket,
			COUNT(*) FILTER (WHERE allowed = TRUE),
			COUNT(*) FILTER (WHERE allowed = FALSE)
		FROM request_logs
		WHERE api_key_id = $1 AND created_at > NOW() - INTERVAL '1 hour'
		GROUP BY bucket ORDER BY bucket ASC
	`, apiKeyID)
	if err != nil {
		return stats, err
	}
	defer rows.Close()

	for rows.Next() {
		var p models.StatsPoint
		if err := rows.Scan(&p.Timestamp, &p.Allowed, &p.Blocked); err != nil {
			return stats, err
		}
		stats.Series = append(stats.Series, p)
	}

	if stats.Series == nil {
		stats.Series = []models.StatsPoint{}
	}

	return stats, rows.Err()
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

// scanAPIKey scans a row into an APIKey struct.
// Accepts both *pgx.Row and pgx.Rows via the pgx.Row interface.
type pgxScanner interface {
	Scan(dest ...any) error
}

func scanAPIKey(row pgxScanner) (models.APIKey, error) {
	var k models.APIKey
	err := row.Scan(
		&k.ID, &k.Key, &k.Name, &k.Description,
		&k.Config.Algorithm, &k.Config.Limit, &k.Config.WindowSecs,
		&k.Enabled, &k.CreatedAt, &k.UpdatedAt,
	)
	return k, err
}
