# syntax=docker/dockerfile:1

# ── Stage 1: Build ───────────────────────────────────────────────────────────
FROM golang:1.22-alpine AS builder

WORKDIR /app

# Install git for go module downloads
RUN apk add --no-cache git

# Cache module downloads separately from source code
COPY go.mod go.sum* ./
RUN go mod download

# Copy source and build a statically linked binary
COPY . .
RUN CGO_ENABLED=0 GOOS=linux go build \
    -ldflags="-s -w" \
    -o /rate-limiter-api \
    ./cmd/server

# ── Stage 2: Run ─────────────────────────────────────────────────────────────
FROM alpine:3.19

# ca-certificates for HTTPS calls, timezone data for correct timestamps
RUN apk add --no-cache ca-certificates tzdata

WORKDIR /app

COPY --from=builder /rate-limiter-api .

EXPOSE 8080

# Run as non-root for security
RUN addgroup -S appgroup && adduser -S appuser -G appgroup
USER appuser

CMD ["./rate-limiter-api"]
