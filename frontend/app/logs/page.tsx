"use client";

import { useEffect, useState, useCallback } from "react";
import { api, APIKey, RequestLog } from "@/lib/api";
import LogTable from "@/components/LogTable";
import { RefreshCw, Filter } from "lucide-react";

/**
 * Request Logs page — shows recent rate limit decisions with filters
 * for API key and limit controls. Auto-refreshes every 3 seconds.
 */
export default function LogsPage() {
  const [logs, setLogs] = useState<RequestLog[]>([]);
  const [keys, setKeys] = useState<APIKey[]>([]);
  const [selectedKeyId, setSelectedKeyId] = useState("");
  const [limit, setLimit] = useState("100");
  const [loading, setLoading] = useState(true);
  const [lastRefresh, setLastRefresh] = useState<Date>(new Date());

  // Map key id → name for display in table
  const keyMap: Record<string, string> = {};
  keys.forEach((k) => {
    keyMap[k.id] = k.name;
  });

  const fetchLogs = useCallback(async () => {
    try {
      const data = await api.logs.list(
        selectedKeyId || undefined,
        parseInt(limit, 10)
      );
      setLogs(data);
      setLastRefresh(new Date());
    } finally {
      setLoading(false);
    }
  }, [selectedKeyId, limit]);

  useEffect(() => {
    api.keys.list().then(setKeys).catch(() => {});
  }, []);

  useEffect(() => {
    setLoading(true);
    fetchLogs();
    const interval = setInterval(fetchLogs, 3000);
    return () => clearInterval(interval);
  }, [fetchLogs]);

  const allowedCount = logs.filter((l) => l.allowed).length;
  const blockedCount = logs.filter((l) => !l.allowed).length;
  const blockRate =
    logs.length > 0 ? Math.round((blockedCount / logs.length) * 100) : 0;

  return (
    <div className="flex flex-col gap-8 animate-slide-up">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-text-primary tracking-tight">
            Request Logs
          </h1>
          <p className="text-text-muted text-sm mt-1">
            Live feed of rate limit decisions · Refreshes every 3s
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs text-text-muted">
          <RefreshCw className="w-3.5 h-3.5 animate-spin" style={{ animationDuration: "3s" }} />
          <span>
            Last refresh:{" "}
            {lastRefresh.toLocaleTimeString([], {
              hour: "2-digit",
              minute: "2-digit",
              second: "2-digit",
            })}
          </span>
        </div>
      </div>

      {/* Quick stats */}
      <div className="grid grid-cols-3 gap-4">
        <div className="card-sm flex flex-col gap-1">
          <span className="text-[10px] font-medium text-text-muted uppercase tracking-wider">
            Showing
          </span>
          <span className="text-2xl font-bold font-mono text-text-primary">
            {logs.length}
          </span>
          <span className="text-[10px] text-text-muted">requests</span>
        </div>
        <div className="card-sm flex flex-col gap-1">
          <span className="text-[10px] font-medium text-text-muted uppercase tracking-wider">
            Allowed
          </span>
          <span className="text-2xl font-bold font-mono text-success">
            {allowedCount}
          </span>
          <span className="text-[10px] text-text-muted">passed</span>
        </div>
        <div className="card-sm flex flex-col gap-1">
          <span className="text-[10px] font-medium text-text-muted uppercase tracking-wider">
            Block Rate
          </span>
          <span className="text-2xl font-bold font-mono text-danger">
            {blockRate}%
          </span>
          <span className="text-[10px] text-text-muted">{blockedCount} blocked</span>
        </div>
      </div>

      {/* Filters */}
      <div className="card-sm flex flex-wrap gap-4 items-end">
        <div className="flex items-center gap-2 text-xs text-text-muted">
          <Filter className="w-4 h-4" />
          <span className="font-medium">Filters</span>
        </div>

        <div className="flex flex-col gap-1.5">
          <label className="text-[10px] font-medium text-text-muted uppercase tracking-wider">
            API Key
          </label>
          <select
            className="select text-xs py-1.5 min-w-[180px]"
            value={selectedKeyId}
            onChange={(e) => setSelectedKeyId(e.target.value)}
          >
            <option value="">All keys</option>
            {keys.map((k) => (
              <option key={k.id} value={k.id}>
                {k.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-col gap-1.5">
          <label className="text-[10px] font-medium text-text-muted uppercase tracking-wider">
            Limit
          </label>
          <select
            className="select text-xs py-1.5"
            value={limit}
            onChange={(e) => setLimit(e.target.value)}
          >
            <option value="50">50</option>
            <option value="100">100</option>
            <option value="200">200</option>
            <option value="500">500</option>
          </select>
        </div>

        <button
          className="btn-ghost text-xs py-1.5"
          onClick={() => {
            setSelectedKeyId("");
            setLimit("100");
          }}
        >
          Clear filters
        </button>
      </div>

      {/* Log table */}
      {loading ? (
        <div className="card animate-pulse h-48" />
      ) : (
        <LogTable logs={logs} keyMap={keyMap} />
      )}
    </div>
  );
}
