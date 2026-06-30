"use client";

import { useEffect, useState, useCallback } from "react";
import { api, APIKey, CreateKeyPayload, Algorithm } from "@/lib/api";
import KeyTable from "@/components/KeyTable";
import StatsChart from "@/components/StatsChart";
import { Plus, X, ChevronDown } from "lucide-react";

/**
 * API Key management page.
 * Allows creating, editing, deleting keys and switching algorithms.
 * Selecting a key shows its live stats chart below the form.
 */
export default function KeysPage() {
  const [keys, setKeys] = useState<APIKey[]>([]);
  const [selectedKey, setSelectedKey] = useState<APIKey | null>(null);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Form state
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [algorithm, setAlgorithm] = useState<Algorithm>("token_bucket");
  const [limit, setLimit] = useState("100");
  const [windowSecs, setWindowSecs] = useState("60");

  const fetchKeys = useCallback(async () => {
    try {
      const data = await api.keys.list();
      setKeys(data);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchKeys();
  }, [fetchKeys]);

  const resetForm = () => {
    setName("");
    setDescription("");
    setAlgorithm("token_bucket");
    setLimit("100");
    setWindowSecs("60");
    setFormError(null);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setFormError(null);

    const payload: CreateKeyPayload = {
      name: name.trim(),
      description: description.trim(),
      config: {
        algorithm,
        limit: parseInt(limit, 10),
        window_secs: parseInt(windowSecs, 10),
      },
    };

    try {
      await api.keys.create(payload);
      await fetchKeys();
      setShowForm(false);
      resetForm();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Failed to create key");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex flex-col gap-8 animate-slide-up">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-text-primary tracking-tight">
            API Keys
          </h1>
          <p className="text-text-muted text-sm mt-1">
            Create and manage API keys with individual rate limit configurations
          </p>
        </div>
        <button
          className="btn-primary"
          onClick={() => {
            setShowForm(!showForm);
            if (!showForm) resetForm();
          }}
        >
          {showForm ? (
            <>
              <X className="w-4 h-4" /> Cancel
            </>
          ) : (
            <>
              <Plus className="w-4 h-4" /> New Key
            </>
          )}
        </button>
      </div>

      {/* Create key form */}
      {showForm && (
        <div className="card animate-slide-up">
          <h2 className="text-base font-semibold text-text-primary mb-5">
            Create New API Key
          </h2>
          <form onSubmit={handleCreate} className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Name */}
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium text-text-secondary">
                Key Name <span className="text-danger">*</span>
              </label>
              <input
                className="input"
                placeholder="e.g. My App Production"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </div>

            {/* Description */}
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium text-text-secondary">
                Description
              </label>
              <input
                className="input"
                placeholder="Optional description"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>

            {/* Algorithm */}
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium text-text-secondary">
                Algorithm
              </label>
              <div className="relative">
                <select
                  className="select appearance-none pr-8"
                  value={algorithm}
                  onChange={(e) => setAlgorithm(e.target.value as Algorithm)}
                >
                  <option value="token_bucket">Token Bucket (smooth, burst-friendly)</option>
                  <option value="sliding_window">Sliding Window (precise counting)</option>
                </select>
                <ChevronDown className="w-4 h-4 text-text-muted absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>
              <p className="text-[10px] text-text-muted">
                {algorithm === "token_bucket"
                  ? "Allows bursts up to the limit; tokens refill at a steady rate."
                  : "Counts all requests in a rolling time window; no burst allowance."}
              </p>
            </div>

            {/* Limit + Window */}
            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-text-secondary">
                  Request Limit
                </label>
                <input
                  className="input"
                  type="number"
                  min="1"
                  placeholder="100"
                  value={limit}
                  onChange={(e) => setLimit(e.target.value)}
                  required
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-text-secondary">
                  Window (seconds)
                </label>
                <input
                  className="input"
                  type="number"
                  min="1"
                  placeholder="60"
                  value={windowSecs}
                  onChange={(e) => setWindowSecs(e.target.value)}
                  required
                />
              </div>
            </div>

            {/* Error */}
            {formError && (
              <div className="col-span-full text-danger text-sm bg-danger-dim border border-danger/20 rounded-lg px-3 py-2">
                {formError}
              </div>
            )}

            {/* Submit */}
            <div className="col-span-full flex gap-3">
              <button type="submit" className="btn-primary" disabled={submitting}>
                {submitting ? "Creating…" : "Create API Key"}
              </button>
              <button
                type="button"
                className="btn-ghost"
                onClick={() => {
                  setShowForm(false);
                  resetForm();
                }}
              >
                Cancel
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Key table */}
      {loading ? (
        <div className="card animate-pulse h-32" />
      ) : (
        <KeyTable
          keys={keys}
          onUpdate={fetchKeys}
          onSelect={setSelectedKey}
          selectedId={selectedKey?.id ?? null}
        />
      )}

      {/* Live stats for selected key */}
      {selectedKey && (
        <div className="animate-slide-up">
          <h2 className="text-base font-semibold text-text-primary mb-4">
            Live Stats
          </h2>
          <StatsChart selectedKey={selectedKey} />
        </div>
      )}
    </div>
  );
}
