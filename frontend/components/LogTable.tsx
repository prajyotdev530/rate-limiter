"use client";

import { RequestLog } from "@/lib/api";
import { format } from "date-fns";
import { CheckCircle, XCircle } from "lucide-react";

interface Props {
  logs: RequestLog[];
  keyMap?: Record<string, string>; // id -> name
}

/**
 * LogTable renders a paginated table of request logs with color-coded
 * allowed/blocked status, IP address, remaining count, and reset time.
 */
export default function LogTable({ logs, keyMap = {} }: Props) {
  if (logs.length === 0) {
    return (
      <div className="card flex items-center justify-center py-16">
        <p className="text-text-muted text-sm">No request logs yet</p>
      </div>
    );
  }

  return (
    <div className="card p-0 overflow-hidden">
      <div className="table-wrapper">
        <table className="data-table">
          <thead>
            <tr>
              <th>Status</th>
              <th>API Key</th>
              <th>IP Address</th>
              <th>Remaining</th>
              <th>Reset At</th>
              <th>Timestamp</th>
            </tr>
          </thead>
          <tbody>
            {logs.map((log) => (
              <tr key={log.id}>
                {/* Status badge */}
                <td>
                  {log.allowed ? (
                    <span className="badge-allowed">
                      <CheckCircle className="w-3 h-3" />
                      Allowed
                    </span>
                  ) : (
                    <span className="badge-blocked">
                      <XCircle className="w-3 h-3" />
                      Blocked
                    </span>
                  )}
                </td>

                {/* API key name or truncated ID */}
                <td>
                  <span className="text-xs font-medium text-text-secondary">
                    {keyMap[log.api_key_id] || (
                      <code className="text-[10px] font-mono text-text-muted">
                        {log.api_key_id.slice(0, 8)}…
                      </code>
                    )}
                  </span>
                </td>

                {/* IP */}
                <td>
                  <code className="text-xs font-mono text-text-muted">
                    {log.ip_address || "—"}
                  </code>
                </td>

                {/* Remaining */}
                <td>
                  <span className="font-mono text-xs font-semibold text-primary">
                    {log.remaining}
                  </span>
                </td>

                {/* Reset at */}
                <td>
                  <span className="text-[10px] text-text-muted font-mono">
                    {format(new Date(log.reset_at), "HH:mm:ss")}
                  </span>
                </td>

                {/* Created at */}
                <td>
                  <span className="text-[10px] text-text-muted">
                    {format(new Date(log.created_at), "MMM d, HH:mm:ss")}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
