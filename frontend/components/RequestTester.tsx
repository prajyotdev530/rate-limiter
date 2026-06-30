"use client";

import { useState, useRef } from "react";
import { APIKey } from "@/lib/api";
import { Play, Square, Zap, Clock, RotateCcw, ChevronDown } from "lucide-react";
import clsx from "clsx";

interface RequestResult {
  id: number;
  status: number;
  allowed: boolean;
  remaining: number;
  resetAt: string;
  message?: string;
  latencyMs: number;
  timestamp: string;
}

interface Props {
  keys: APIKey[];
}

/**
 * RequestTester lets you fire batches of /api/check requests directly
 * from the dashboard. Select a key, choose burst count & delay, then
 * watch results stream in with live allowed/blocked status.
 */
export default function RequestTester({ keys }: Props) {
  const [selectedKeyId, setSelectedKeyId] = useState<string>("");
  const [count, setCount] = useState(10);
  const [delayMs, setDelayMs] = useState(200);
  const [results, setResults] = useState<RequestResult[]>([]);
  const [running, setRunning] = useState(false);
  const [sent, setSent] = useState(0);
  const stopRef = useRef(false);

  const selectedKey = keys.find((k) => k.id === selectedKeyId) ?? null;

  const allowedCount = results.filter((r) => r.allowed).length;
  const blockedCount = results.filter((r) => !r.allowed).length;
  const avgLatency =
    results.length > 0
      ? Math.round(results.reduce((s, r) => s + r.latencyMs, 0) / results.length)
      : 0;

  const reset = () => {
    setResults([]);
    setSent(0);
  };

  const stop = () => {
    stopRef.current = true;
  };

  const run = async () => {
    if (!selectedKey) return;
    stopRef.current = false;
    setResults([]);
    setSent(0);
    setRunning(true);

    const BASE_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8080";

    for (let i = 0; i < count; i++) {
      if (stopRef.current) break;

      const start = performance.now();
      let result: RequestResult;

      try {
        const res = await fetch(`${BASE_URL}/api/check`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            api_key: selectedKey.key,
            ip_address: "dashboard-tester",
          }),
        });

        const latencyMs = Math.round(performance.now() - start);
        const body = await res.json();

        result = {
          id: i + 1,
          status: res.status,
          allowed: body.allowed ?? res.ok,
          remaining: body.remaining ?? 0,
          resetAt: body.reset_at ?? "",
          message: body.message,
          latencyMs,
          timestamp: new Date().toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
            second: "2-digit",
            fractionalSecondDigits: 1,
          } as any),
        };
      } catch (err) {
        result = {
          id: i + 1,
          status: 0,
          allowed: false,
          remaining: 0,
          resetAt: "",
          message: err instanceof Error ? err.message : "Network error",
          latencyMs: Math.round(performance.now() - start),
          timestamp: new Date().toLocaleTimeString(),
        };
      }

      setResults((prev) => [result, ...prev]);
      setSent(i + 1);

      if (i < count - 1 && delayMs > 0 && !stopRef.current) {
        await sleep(delayMs);
      }
    }

    setRunning(false);
  };

  return (
    <div className="card flex flex-col gap-5">
      {/* Header */}
      <div className="flex items-center gap-3">
        <div className="w-8 h-8 rounded-lg bg-primary/15 border border-primary/30 flex items-center justify-center">
          <Zap className="w-4 h-4 text-primary" />
        </div>
        <div>
          <h2 className="text-base font-semibold text-text-primary">
            Request Tester
          </h2>
          <p className="text-xs text-text-muted">
            Fire requests directly from the dashboard and watch them live
          </p>
        </div>
      </div>

      {/* Controls */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* API Key selector */}
        <div className="flex flex-col gap-1.5 lg:col-span-2">
          <label className="text-[10px] font-semibold text-text-muted uppercase tracking-wider">
            API Key
          </label>
          <div className="relative">
            <select
              className="select appearance-none pr-8 text-sm"
              value={selectedKeyId}
              onChange={(e) => {
                setSelectedKeyId(e.target.value);
                reset();
              }}
              disabled={running}
            >
              <option value="">— Select a key —</option>
              {keys.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.name} · {k.config.limit} req / {k.config.window_secs}s ·{" "}
                  {k.config.algorithm.replace("_", " ")}
                </option>
              ))}
            </select>
            <ChevronDown className="w-4 h-4 text-text-muted absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          </div>
          {selectedKey && (
            <p className="text-[10px] text-text-muted font-mono">
              {selectedKey.key.slice(0, 28)}…
            </p>
          )}
        </div>

        {/* Burst count */}
        <div className="flex flex-col gap-1.5">
          <label className="text-[10px] font-semibold text-text-muted uppercase tracking-wider flex items-center gap-1">
            <Zap className="w-3 h-3" /> Requests to Send
          </label>
          <input
            type="number"
            min={1}
            max={200}
            className="input text-sm"
            value={count}
            onChange={(e) => setCount(parseInt(e.target.value) || 1)}
            disabled={running}
          />
        </div>

        {/* Delay */}
        <div className="flex flex-col gap-1.5">
          <label className="text-[10px] font-semibold text-text-muted uppercase tracking-wider flex items-center gap-1">
            <Clock className="w-3 h-3" /> Delay Between (ms)
          </label>
          <input
            type="number"
            min={0}
            max={5000}
            step={50}
            className="input text-sm"
            value={delayMs}
            onChange={(e) => setDelayMs(parseInt(e.target.value) || 0)}
            disabled={running}
          />
        </div>
      </div>

      {/* Quick preset buttons */}
      <div className="flex flex-wrap gap-2">
        <span className="text-[10px] font-semibold text-text-muted uppercase tracking-wider self-center mr-1">
          Presets:
        </span>
        {[
          { label: "Rapid Burst", count: 10, delay: 0 },
          { label: "Normal Traffic", count: 20, delay: 300 },
          { label: "Stress Test", count: 50, delay: 50 },
          { label: "Slow Drip", count: 10, delay: 1000 },
        ].map((p) => (
          <button
            key={p.label}
            disabled={running}
            onClick={() => {
              setCount(p.count);
              setDelayMs(p.delay);
              reset();
            }}
            className="text-[10px] px-2.5 py-1 rounded-md border border-border text-text-muted hover:text-text-primary hover:border-border-bright hover:bg-surface-2 transition-all disabled:opacity-40 cursor-pointer"
          >
            {p.label}
            <span className="ml-1 text-text-muted">
              {p.count}req / {p.delay}ms
            </span>
          </button>
        ))}
      </div>

      {/* Action buttons + live progress */}
      <div className="flex items-center gap-3 flex-wrap">
        {!running ? (
          <button
            className="btn-primary"
            onClick={run}
            disabled={!selectedKey}
          >
            <Play className="w-4 h-4" />
            Fire {count} Requests
          </button>
        ) : (
          <button className="btn-danger" onClick={stop}>
            <Square className="w-4 h-4" />
            Stop
          </button>
        )}

        <button
          className="btn-ghost"
          onClick={reset}
          disabled={running}
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Clear
        </button>

        {/* Progress bar */}
        {running && (
          <div className="flex items-center gap-3 flex-1 min-w-[160px]">
            <div className="flex-1 h-1.5 bg-surface-3 rounded-full overflow-hidden">
              <div
                className="h-full bg-primary rounded-full transition-all duration-150"
                style={{ width: `${(sent / count) * 100}%` }}
              />
            </div>
            <span className="text-xs text-text-muted font-mono whitespace-nowrap">
              {sent} / {count}
            </span>
          </div>
        )}
      </div>

      {/* Summary chips — shown once results exist */}
      {results.length > 0 && (
        <div className="flex flex-wrap gap-3 p-3 bg-surface-2 rounded-lg border border-border/50 animate-fade-in">
          <Chip label="Sent" value={results.length} color="text-text-primary" />
          <Chip label="Allowed" value={allowedCount} color="text-success" />
          <Chip label="Blocked" value={blockedCount} color="text-danger" />
          <Chip
            label="Block Rate"
            value={`${Math.round((blockedCount / results.length) * 100)}%`}
            color={blockedCount > 0 ? "text-danger" : "text-success"}
          />
          <Chip label="Avg Latency" value={`${avgLatency}ms`} color="text-primary" />
        </div>
      )}

      {/* Results stream */}
      {results.length > 0 && (
        <div className="flex flex-col gap-0 max-h-72 overflow-y-auto rounded-lg border border-border overflow-hidden">
          {/* Table header */}
          <div className="grid grid-cols-[40px_70px_80px_1fr_90px_80px] gap-2 px-3 py-2 bg-surface-3 border-b border-border sticky top-0 z-10">
            {["#", "Status", "Result", "Message / Reset", "Remaining", "Latency"].map((h) => (
              <span key={h} className="text-[10px] font-semibold text-text-muted uppercase tracking-wider">
                {h}
              </span>
            ))}
          </div>

          {/* Rows */}
          {results.map((r) => (
            <div
              key={r.id}
              className={clsx(
                "grid grid-cols-[40px_70px_80px_1fr_90px_80px] gap-2 px-3 py-2 border-b border-border/30 text-xs items-center transition-colors",
                r.allowed ? "hover:bg-success/5" : "hover:bg-danger/5"
              )}
            >
              {/* # */}
              <span className="font-mono text-text-muted">{r.id}</span>

              {/* HTTP status */}
              <span
                className={clsx(
                  "font-mono font-semibold",
                  r.status === 200
                    ? "text-success"
                    : r.status === 429
                    ? "text-danger"
                    : "text-warning"
                )}
              >
                {r.status || "ERR"}
              </span>

              {/* Badge */}
              {r.allowed ? (
                <span className="badge-allowed w-fit">✓ Allowed</span>
              ) : (
                <span className="badge-blocked w-fit">✗ Blocked</span>
              )}

              {/* Message or reset time */}
              <span className="text-text-muted truncate">
                {r.message ||
                  (r.resetAt
                    ? `resets ${new Date(r.resetAt).toLocaleTimeString()}`
                    : "—")}
              </span>

              {/* Remaining */}
              <span className="font-mono text-primary font-semibold">
                {r.remaining} left
              </span>

              {/* Latency */}
              <span
                className={clsx(
                  "font-mono",
                  r.latencyMs < 10
                    ? "text-success"
                    : r.latencyMs < 50
                    ? "text-warning"
                    : "text-danger"
                )}
              >
                {r.latencyMs}ms
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Empty state */}
      {results.length === 0 && !running && (
        <div className="flex flex-col items-center justify-center py-10 gap-2 border border-dashed border-border rounded-lg">
          <Zap className="w-8 h-8 text-text-muted opacity-50" />
          <p className="text-sm text-text-muted">
            Select a key and click <span className="text-primary font-medium">Fire Requests</span>
          </p>
          <p className="text-xs text-text-muted">Results stream in live as each request completes</p>
        </div>
      )}
    </div>
  );
}

function Chip({
  label,
  value,
  color,
}: {
  label: string;
  value: string | number;
  color: string;
}) {
  return (
    <div className="flex flex-col items-center gap-0.5 px-3 py-1.5 bg-surface rounded-lg border border-border/50">
      <span className="text-[9px] font-semibold text-text-muted uppercase tracking-wider">
        {label}
      </span>
      <span className={clsx("text-sm font-bold font-mono", color)}>{value}</span>
    </div>
  );
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
