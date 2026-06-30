"use client";

import { useState } from "react";
import { format } from "date-fns";
import { api, APIKey, UpdateKeyPayload } from "@/lib/api";
import {
  Copy,
  Trash2,
  ToggleLeft,
  ToggleRight,
  Check,
  ChevronDown,
} from "lucide-react";
import clsx from "clsx";

interface Props {
  keys: APIKey[];
  onUpdate: () => void;
  onSelect: (key: APIKey) => void;
  selectedId: string | null;
}

/**
 * KeyTable renders the list of API keys with inline algorithm switcher,
 * enable/disable toggle, copy-to-clipboard, and delete actions.
 */
export default function KeyTable({ keys, onUpdate, onSelect, selectedId }: Props) {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [loadingId, setLoadingId] = useState<string | null>(null);

  const copyKey = async (key: string, id: string) => {
    await navigator.clipboard.writeText(key);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const toggleEnabled = async (apiKey: APIKey) => {
    setLoadingId(apiKey.id);
    try {
      const payload: UpdateKeyPayload = { enabled: !apiKey.enabled };
      await api.keys.update(apiKey.id, payload);
      onUpdate();
    } finally {
      setLoadingId(null);
    }
  };

  const switchAlgorithm = async (apiKey: APIKey, newAlgo: string) => {
    setLoadingId(apiKey.id);
    try {
      await api.keys.update(apiKey.id, {
        config: { ...apiKey.config, algorithm: newAlgo as any },
      });
      onUpdate();
    } finally {
      setLoadingId(null);
    }
  };

  const deleteKey = async (id: string) => {
    if (!confirm("Delete this API key? This action cannot be undone.")) return;
    setLoadingId(id);
    try {
      await api.keys.delete(id);
      onUpdate();
    } finally {
      setLoadingId(null);
    }
  };

  if (keys.length === 0) {
    return (
      <div className="card flex flex-col items-center justify-center py-16 gap-3">
        <p className="text-text-muted text-sm">No API keys yet</p>
        <p className="text-text-muted text-xs">
          Create one to get started
        </p>
      </div>
    );
  }

  return (
    <div className="card p-0 overflow-hidden">
      <div className="table-wrapper">
        <table className="data-table">
          <thead>
            <tr>
              <th>Name</th>
              <th>API Key</th>
              <th>Algorithm</th>
              <th>Limit</th>
              <th>Window</th>
              <th>Status</th>
              <th>Created</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {keys.map((key) => {
              const isSelected = key.id === selectedId;
              const isLoading = loadingId === key.id;

              return (
                <tr
                  key={key.id}
                  className={clsx(
                    "cursor-pointer",
                    isSelected && "bg-primary/5 border-l-2 border-l-primary"
                  )}
                  onClick={() => onSelect(key)}
                >
                  {/* Name */}
                  <td>
                    <div className="font-medium text-text-primary text-xs">
                      {key.name}
                    </div>
                    {key.description && (
                      <div className="text-[10px] text-text-muted mt-0.5 max-w-[140px] truncate">
                        {key.description}
                      </div>
                    )}
                  </td>

                  {/* Key with copy button */}
                  <td>
                    <div className="flex items-center gap-2">
                      <code className="text-[10px] font-mono text-text-muted bg-surface-3 px-2 py-0.5 rounded max-w-[130px] truncate block">
                        {key.key}
                      </code>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          copyKey(key.key, key.id);
                        }}
                        className="text-text-muted hover:text-primary transition-colors flex-shrink-0"
                        title="Copy API key"
                      >
                        {copiedId === key.id ? (
                          <Check className="w-3.5 h-3.5 text-success" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  </td>

                  {/* Algorithm inline switcher */}
                  <td onClick={(e) => e.stopPropagation()}>
                    <div className="relative inline-flex items-center gap-1">
                      <select
                        value={key.config.algorithm}
                        disabled={isLoading}
                        onChange={(e) => switchAlgorithm(key, e.target.value)}
                        className="text-[11px] bg-surface-3 border border-border rounded px-2 py-1 text-text-secondary focus:outline-none focus:border-primary cursor-pointer appearance-none pr-6 disabled:opacity-50"
                      >
                        <option value="token_bucket">Token Bucket</option>
                        <option value="sliding_window">Sliding Window</option>
                      </select>
                      <ChevronDown className="w-3 h-3 text-text-muted absolute right-1.5 pointer-events-none" />
                    </div>
                  </td>

                  {/* Limit */}
                  <td>
                    <span className="font-mono text-xs text-primary font-semibold">
                      {key.config.limit}
                    </span>
                    <span className="text-[10px] text-text-muted ml-1">req</span>
                  </td>

                  {/* Window */}
                  <td>
                    <span className="font-mono text-xs text-text-secondary">
                      {key.config.window_secs}s
                    </span>
                  </td>

                  {/* Enabled toggle */}
                  <td onClick={(e) => e.stopPropagation()}>
                    <button
                      onClick={() => toggleEnabled(key)}
                      disabled={isLoading}
                      className="disabled:opacity-50"
                      title={key.enabled ? "Disable key" : "Enable key"}
                    >
                      {key.enabled ? (
                        <ToggleRight className="w-6 h-6 text-success" />
                      ) : (
                        <ToggleLeft className="w-6 h-6 text-text-muted" />
                      )}
                    </button>
                  </td>

                  {/* Created at */}
                  <td>
                    <span className="text-[10px] text-text-muted">
                      {format(new Date(key.created_at), "MMM d, HH:mm")}
                    </span>
                  </td>

                  {/* Delete */}
                  <td onClick={(e) => e.stopPropagation()}>
                    <button
                      onClick={() => deleteKey(key.id)}
                      disabled={isLoading}
                      className="text-text-muted hover:text-danger transition-colors disabled:opacity-50"
                      title="Delete key"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
