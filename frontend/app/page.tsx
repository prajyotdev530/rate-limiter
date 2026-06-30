"use client";

import { useEffect, useState, useCallback } from "react";
import { api, APIKey } from "@/lib/api";
import StatsChart from "@/components/StatsChart";
import KeyTable from "@/components/KeyTable";
import RequestTester from "@/components/RequestTester";
import { Activity, Key, ShieldCheck, ShieldOff } from "lucide-react";

/**
 * Dashboard home page — shows aggregate stats, live chart, and key list.
 * Selecting a key from the table focuses the live chart on that key.
 */
export default function DashboardPage() {
  const [keys, setKeys] = useState<APIKey[]>([]);
  const [selectedKey, setSelectedKey] = useState<APIKey | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchKeys = useCallback(async () => {
    try {
      const data = await api.keys.list();
      setKeys(data);
      // Auto-select first key if none selected
      if (!selectedKey && data.length > 0) {
        setSelectedKey(data[0]);
      }
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load keys");
    } finally {
      setLoading(false);
    }
  }, [selectedKey]);

  useEffect(() => {
    fetchKeys();
    const interval = setInterval(fetchKeys, 5000);
    return () => clearInterval(interval);
  }, []);

  const enabledCount = keys.filter((k) => k.enabled).length;
  const disabledCount = keys.length - enabledCount;

  return (
    <div className="flex flex-col gap-8 animate-slide-up">
      {/* Page header */}
      <div>
        <h1 className="text-2xl font-bold text-text-primary tracking-tight">
          Rate Limiter Dashboard
        </h1>
        <p className="text-text-muted text-sm mt-1">
          Monitor and manage distributed rate limits in real-time
        </p>
      </div>

      {/* Summary stat cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <SummaryCard
          icon={<Key className="w-5 h-5 text-primary" />}
          label="Total Keys"
          value={keys.length}
          bg="bg-primary-dim"
        />
        <SummaryCard
          icon={<Activity className="w-5 h-5 text-success" />}
          label="Active Keys"
          value={enabledCount}
          bg="bg-success-dim"
        />
        <SummaryCard
          icon={<ShieldCheck className="w-5 h-5 text-warning" />}
          label="Token Bucket"
          value={keys.filter((k) => k.config.algorithm === "token_bucket").length}
          bg="bg-warning-dim"
        />
        <SummaryCard
          icon={<ShieldOff className="w-5 h-5 text-danger" />}
          label="Disabled Keys"
          value={disabledCount}
          bg="bg-danger-dim"
        />
      </div>

      {/* Error banner */}
      {error && (
        <div className="card border-danger/30 bg-danger-dim text-danger text-sm px-4 py-3 rounded-lg">
          {error}
        </div>
      )}

      {/* Live stats chart */}
      <StatsChart selectedKey={selectedKey} />

      {/* Request Tester */}
      <RequestTester keys={keys} />

      {/* Key list */}
      <div>
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-base font-semibold text-text-primary">
            API Keys
          </h2>
          <a href="/keys" className="text-xs text-primary hover:text-primary-hover transition-colors">
            Manage keys →
          </a>
        </div>
        {loading ? (
          <LoadingSkeleton />
        ) : (
          <KeyTable
            keys={keys}
            onUpdate={fetchKeys}
            onSelect={(k) => setSelectedKey(k)}
            selectedId={selectedKey?.id ?? null}
          />
        )}
      </div>
    </div>
  );
}

function SummaryCard({
  icon,
  label,
  value,
  bg,
}: {
  icon: React.ReactNode;
  label: string;
  value: number;
  bg: string;
}) {
  return (
    <div className="card flex flex-col gap-3">
      <div className={`w-9 h-9 rounded-lg ${bg} flex items-center justify-center`}>
        {icon}
      </div>
      <div>
        <div className="text-2xl font-bold text-text-primary font-mono">{value}</div>
        <div className="text-xs text-text-muted mt-0.5">{label}</div>
      </div>
    </div>
  );
}

function LoadingSkeleton() {
  return (
    <div className="card animate-pulse">
      <div className="h-4 bg-surface-3 rounded w-1/4 mb-4" />
      {[1, 2, 3].map((i) => (
        <div key={i} className="h-12 bg-surface-3 rounded mb-2" />
      ))}
    </div>
  );
}
