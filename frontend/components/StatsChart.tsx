"use client";

import { useEffect, useRef, useState } from "react";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from "recharts";
import { format } from "date-fns";
import { api, StatsResponse, APIKey } from "@/lib/api";
import { TrendingUp, Gauge, RefreshCw } from "lucide-react";
import clsx from "clsx";

interface Props {
  selectedKey: APIKey | null;
}

interface ChartPoint {
  time: string;
  allowed: number;
  blocked: number;
}

const CustomTooltip = ({ active, payload, label }: any) => {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-surface-2 border border-border rounded-lg p-3 shadow-xl text-xs">
      <p className="text-text-muted mb-2">{label}</p>
      {payload.map((p: any) => (
        <div key={p.name} className="flex items-center gap-2 mb-1">
          <div
            className="w-2 h-2 rounded-full"
            style={{ background: p.color }}
          />
          <span className="text-text-secondary capitalize">{p.name}:</span>
          <span className="font-semibold text-text-primary">{p.value}</span>
        </div>
      ))}
    </div>
  );
};

/**
 * StatsChart polls /api/stats/:keyId every second and renders a live line chart
 * of allowed vs blocked requests, plus a token bucket / window count gauge.
 */
export default function StatsChart({ selectedKey }: Props) {
  const [stats, setStats] = useState<StatsResponse | null>(null);
  const [chartData, setChartData] = useState<ChartPoint[]>([]);
  const [error, setError] = useState<string | null>(null);
  const intervalRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    if (!selectedKey) {
      setStats(null);
      setChartData([]);
      return;
    }

    const fetchStats = async () => {
      try {
        const data = await api.stats.get(selectedKey.id);
        setStats(data);
        setError(null);

        // Build chart data from time-series
        const points: ChartPoint[] = data.series.map((p) => ({
          time: format(new Date(p.timestamp), "HH:mm"),
          allowed: Number(p.allowed),
          blocked: Number(p.blocked),
        }));
        setChartData(points);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load stats");
      }
    };

    fetchStats();
    intervalRef.current = setInterval(fetchStats, 1000);
    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
    };
  }, [selectedKey?.id]);

  if (!selectedKey) {
    return (
      <div className="card flex flex-col items-center justify-center h-64 gap-3">
        <TrendingUp className="w-10 h-10 text-text-muted" />
        <p className="text-text-muted text-sm">
          Select an API key to view live stats
        </p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="card flex flex-col items-center justify-center h-64 gap-3">
        <p className="text-danger text-sm">{error}</p>
      </div>
    );
  }

  const isTokenBucket =
    selectedKey.config.algorithm === "token_bucket";
  const liveValue = isTokenBucket
    ? stats?.tokens_left ?? 0
    : stats?.window_count ?? 0;
  const maxValue = selectedKey.config.limit;
  const pct = Math.min(100, (liveValue / maxValue) * 100);
  const pctDisplay = isTokenBucket ? Math.floor(liveValue) : liveValue;

  return (
    <div className="flex flex-col gap-4 animate-fade-in">
      {/* Header row */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-base font-semibold text-text-primary">
            Live Stats — {selectedKey.name}
          </h2>
          <p className="text-xs text-text-muted mt-0.5">
            Polling every 1s · Algorithm:{" "}
            <span className="text-primary font-medium">
              {selectedKey.config.algorithm.replace("_", " ")}
            </span>
          </p>
        </div>
        <RefreshCw className="w-4 h-4 text-text-muted animate-spin" style={{ animationDuration: "3s" }} />
      </div>

      {/* Stat chips */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <StatChip
          label="Total Allowed"
          value={stats?.total_allowed ?? 0}
          color="text-success"
        />
        <StatChip
          label="Total Blocked"
          value={stats?.total_blocked ?? 0}
          color="text-danger"
        />
        <StatChip
          label="Limit"
          value={selectedKey.config.limit}
          color="text-primary"
        />
        <StatChip
          label="Window"
          value={`${selectedKey.config.window_secs}s`}
          color="text-warning"
        />
      </div>

      {/* Live gauge */}
      <div className="card-sm flex flex-col gap-3">
        <div className="flex items-center justify-between text-xs">
          <span className="flex items-center gap-2 text-text-muted">
            <Gauge className="w-4 h-4" />
            {isTokenBucket ? "Tokens Remaining" : "Requests in Window"}
          </span>
          <span className="font-mono font-semibold text-text-primary">
            {pctDisplay} / {maxValue}
          </span>
        </div>
        <div className="h-2 bg-surface-3 rounded-full overflow-hidden">
          <div
            className={clsx(
              "h-full rounded-full transition-all duration-500",
              pct > 60
                ? "bg-success"
                : pct > 30
                ? "bg-warning"
                : "bg-danger"
            )}
            style={{ width: `${pct}%` }}
          />
        </div>
      </div>

      {/* Line chart */}
      <div className="card p-4">
        <h3 className="text-xs font-medium text-text-muted mb-4">
          Requests / minute (last hour)
        </h3>
        {chartData.length === 0 ? (
          <div className="h-48 flex items-center justify-center text-text-muted text-sm">
            No data yet — send some requests to this API key
          </div>
        ) : (
          <ResponsiveContainer width="100%" height={220}>
            <LineChart
              data={chartData}
              margin={{ top: 4, right: 8, bottom: 0, left: -20 }}
            >
              <CartesianGrid
                strokeDasharray="3 3"
                stroke="#2a2a40"
                vertical={false}
              />
              <XAxis
                dataKey="time"
                tick={{ fill: "#555570", fontSize: 11 }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                tick={{ fill: "#555570", fontSize: 11 }}
                axisLine={false}
                tickLine={false}
                allowDecimals={false}
              />
              <Tooltip content={<CustomTooltip />} />
              <Legend
                wrapperStyle={{ fontSize: 12, color: "#8b8baa" }}
                iconType="circle"
                iconSize={8}
              />
              <Line
                type="monotone"
                dataKey="allowed"
                stroke="#22d3a0"
                strokeWidth={2}
                dot={false}
                activeDot={{ r: 4, fill: "#22d3a0" }}
              />
              <Line
                type="monotone"
                dataKey="blocked"
                stroke="#f43f5e"
                strokeWidth={2}
                dot={false}
                activeDot={{ r: 4, fill: "#f43f5e" }}
              />
            </LineChart>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  );
}

function StatChip({
  label,
  value,
  color,
}: {
  label: string;
  value: number | string;
  color: string;
}) {
  return (
    <div className="card-sm flex flex-col gap-1">
      <span className="text-[10px] font-medium text-text-muted uppercase tracking-wider">
        {label}
      </span>
      <span className={clsx("text-xl font-bold font-mono", color)}>{value}</span>
    </div>
  );
}
