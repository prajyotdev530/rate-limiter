/**
 * Typed API client for the Rate Limiter backend.
 * All fetch calls go through this module so base URL is configured once.
 */

const BASE_URL =
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:8080";

// ── Types ────────────────────────────────────────────────────────────────────

export type Algorithm = "token_bucket" | "sliding_window";

export interface RateLimitConfig {
  algorithm: Algorithm;
  limit: number;
  window_secs: number;
}

export interface APIKey {
  id: string;
  key: string;
  name: string;
  description: string;
  config: RateLimitConfig;
  enabled: boolean;
  created_at: string;
  updated_at: string;
}

export interface RequestLog {
  id: number;
  api_key_id: string;
  ip_address: string;
  allowed: boolean;
  remaining: number;
  reset_at: string;
  created_at: string;
}

export interface StatsPoint {
  timestamp: string;
  allowed: number;
  blocked: number;
}

export interface StatsResponse {
  api_key_id: string;
  total_allowed: number;
  total_blocked: number;
  tokens_left: number;
  window_count: number;
  series: StatsPoint[];
  last_updated_at: string;
}

export interface CreateKeyPayload {
  name: string;
  description?: string;
  config: RateLimitConfig;
}

export interface UpdateKeyPayload {
  name?: string;
  description?: string;
  config?: RateLimitConfig;
  enabled?: boolean;
}

// ── Helpers ──────────────────────────────────────────────────────────────────

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE_URL}${path}`, {
    headers: { "Content-Type": "application/json", ...options?.headers },
    ...options,
  });

  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body?.error || `HTTP ${res.status}`);
  }

  return res.json() as Promise<T>;
}

// ── API Key Operations ────────────────────────────────────────────────────────

export const api = {
  keys: {
    list: () => request<APIKey[]>("/api/keys"),
    create: (payload: CreateKeyPayload) =>
      request<APIKey>("/api/keys", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    update: (id: string, payload: UpdateKeyPayload) =>
      request<APIKey>(`/api/keys/${id}`, {
        method: "PUT",
        body: JSON.stringify(payload),
      }),
    delete: (id: string) =>
      request<{ message: string }>(`/api/keys/${id}`, { method: "DELETE" }),
  },

  stats: {
    get: (keyId: string) => request<StatsResponse>(`/api/stats/${keyId}`),
  },

  logs: {
    list: (keyId?: string, limit = 100) => {
      const params = new URLSearchParams();
      if (keyId) params.set("key_id", keyId);
      params.set("limit", String(limit));
      return request<RequestLog[]>(`/api/logs?${params.toString()}`);
    },
  },
};
