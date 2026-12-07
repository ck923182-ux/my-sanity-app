"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type RequestLog = {
  id: string;
  method: string;
  path: string;
  status: number;
  duration: number;
  timestamp: string;
  userAgent?: string;
  isDuplicate?: boolean;
  duplicateCount?: number;
  ip?: string;
  country?: string;
  platform?: string;
  device?: string;
  browser?: string;
  errorType?: string;
  errorMessage?: string;
};

type LogsResponse = {
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  logs: RequestLog[];
};

const PAGE_SIZE = 10;

// ── small helper components ────────────────────────────────────────────────

function StatusBadge({ status }: { status: number }) {
  const isSuccess = status >= 200 && status < 300;
  const isRedirect = status >= 300 && status < 400;
  const styles = isSuccess
    ? "bg-green-100 text-green-700"
    : isRedirect
      ? "bg-yellow-100 text-yellow-700"
      : "bg-red-100 text-red-700";
  return (
    <span className={`rounded-full px-3 py-1 text-xs font-semibold ${styles}`}>
      {Number.isFinite(status) ? status : "—"}
    </span>
  );
}

function MethodBadge({ method }: { method: string }) {
  const m = method.toUpperCase();
  const styles: Record<string, string> = {
    GET: "bg-blue-100 text-blue-700",
    POST: "bg-purple-100 text-purple-700",
    PUT: "bg-orange-100 text-orange-700",
    PATCH: "bg-indigo-100 text-indigo-700",
    DELETE: "bg-red-100 text-red-700",
  };
  return (
    <span
      className={`rounded-md px-2 py-1 text-[11px] font-bold ${styles[m] ?? "bg-slate-100 text-slate-700"}`}
    >
      {m || "—"}
    </span>
  );
}

function durationClass(d: number) {
  if (!Number.isFinite(d)) return "text-slate-500";
  if (d >= 2000) return "text-red-600 font-bold";
  if (d >= 1000) return "text-orange-600 font-semibold";
  if (d >= 500) return "text-amber-600";
  return "text-green-600";
}

function formatTime(ts: string) {
  const d = new Date(Number.isFinite(Number(ts)) ? Number(ts) : ts);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleString();
}

// ── main component ─────────────────────────────────────────────────────────

export default function RequestLogsPage() {
  const [data, setData] = useState<LogsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [page, setPage] = useState(1);
  const [lastUpdated, setLastUpdated] = useState<string | null>(null);

  // reset / confirm state
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [resetError, setResetError] = useState("");

  const inFlight = useRef(false);

  const fetchLogs = useCallback(
    async (targetPage = page, silent = false) => {
      if (inFlight.current) return;
      inFlight.current = true;
      if (!silent) setRefreshing(true);

      try {
        const res = await fetch(
          `/api/agent/logs?page=${targetPage}&limit=${PAGE_SIZE}`,
          { cache: "no-store" },
        );

        if (!res.ok) throw new Error(`HTTP ${res.status}`);

        const result = (await res.json()) as LogsResponse;

        setData(result);
        setError("");
        setLastUpdated(new Date().toISOString());
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "Failed to load logs.",
        );
      } finally {
        inFlight.current = false;
        setLoading(false);
        setRefreshing(false);
      }
    },
    [page],
  );

  // Auto-refresh every 10 s, but only while on page 1 (latest).
  useEffect(() => {
    void fetchLogs(page);

    if (page !== 1) return;

    const id = setInterval(() => void fetchLogs(1, true), 10_000);
    return () => clearInterval(id);
  }, [fetchLogs, page]);

  const goTo = (p: number) => {
    setPage(p);
    void fetchLogs(p);
  };

  const resetAllData = useCallback(async () => {
    setResetting(true);
    setResetError("");
    try {
      const res = await fetch("/api/agent/reset", { method: "POST" });
      const json = (await res.json()) as { success: boolean; message?: string };
      if (!res.ok || !json.success) throw new Error(json.message ?? "Reset failed.");
      setData({ total: 0, page: 1, limit: PAGE_SIZE, totalPages: 0, logs: [] });
      setPage(1);
      setShowResetConfirm(false);
    } catch (err) {
      setResetError(err instanceof Error ? err.message : "Reset failed.");
    } finally {
      setResetting(false);
    }
  }, []);

  // ── derived values ────────────────────────────────────────────────────
  const logs = data?.logs ?? [];
  const total = data?.total ?? 0;
  const totalPages = data?.totalPages ?? 1;

  // ── render ────────────────────────────────────────────────────────────

  if (loading) {
    return (
      <div className="flex min-h-[400px] items-center justify-center">
        <div className="text-center">
          <div className="mx-auto mb-3 h-8 w-8 animate-spin rounded-full border-4 border-slate-200 border-t-blue-600" />
          <p className="text-sm text-slate-500">Loading request logs…</p>
        </div>
      </div>
    );
  }

  if (!data && error) {
    return (
      <div className="rounded-xl border border-red-200 bg-red-50 p-6">
        <h2 className="font-semibold text-red-800">Could not load request logs</h2>
        <p className="mt-1 text-sm text-red-700">{error}</p>
        <button
          type="button"
          onClick={() => void fetchLogs()}
          disabled={refreshing}
          className="mt-4 rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-60"
        >
          Try again
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">

      {/* ── header ─────────────────────────────────────────────────────── */}
      <div className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Request Logs</h1>
          <p className="mt-1 text-sm text-slate-500">
            Latest API requests captured by the monitoring agent.
          </p>
          <p className="mt-1 text-xs text-slate-400">
            {lastUpdated ? `Updated ${formatTime(lastUpdated)}` : "Waiting…"}
            {refreshing ? " · refreshing…" : ""}
            {page === 1 ? " · auto-refresh every 10 s" : ""}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => void fetchLogs(page)}
            disabled={refreshing}
            className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 shadow-sm hover:bg-slate-50 disabled:opacity-60"
          >
            {refreshing ? "Refreshing…" : "Refresh"}
          </button>

          <button
            type="button"
            onClick={() => { setShowResetConfirm(true); setResetError(""); }}
            className="rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm font-semibold text-red-700 shadow-sm hover:bg-red-100"
          >
            Reset All Data
          </button>

          <div className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-center">
            <p className="text-xs text-slate-500">Total Logs</p>
            <p className="text-xl font-bold text-slate-900">{total.toLocaleString()}</p>
          </div>
        </div>
      </div>

      {/* ── non-blocking refresh error ──────────────────────────────────── */}
      {error && data && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3"
        >
          <p className="text-sm text-amber-800">{error} — showing cached data.</p>
          <button
            type="button"
            onClick={() => void fetchLogs(page)}
            disabled={refreshing}
            className="shrink-0 rounded-lg border border-amber-300 px-3 py-1.5 text-sm font-semibold text-amber-800 hover:bg-amber-100 disabled:opacity-60"
          >
            Retry
          </button>
        </div>
      )}

      {/* ── server crash banner ─────────────────────────────────────────── */}
      {(() => {
        const crashes = logs.filter((l) => l.errorType);
        if (crashes.length === 0) return null;
        return (
          <div className="rounded-xl border border-red-200 bg-red-50 px-5 py-4">
            <div className="flex items-center gap-2">
              <span className="text-lg">🔴</span>
              <p className="font-semibold text-red-800">
                {crashes.length} server crash{crashes.length > 1 ? "es" : ""} detected on this page
              </p>
            </div>
            <div className="mt-3 space-y-2">
              {crashes.map((l) => (
                <div key={l.id} className="rounded-lg border border-red-200 bg-white px-4 py-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <code className="text-xs font-semibold text-slate-700">{l.path}</code>
                    <span className="rounded bg-red-100 px-2 py-0.5 text-xs font-bold text-red-700">{l.errorType}</span>
                    <span className="text-xs text-slate-400">{formatTime(l.timestamp)}</span>
                  </div>
                  {l.errorMessage && (
                    <p className="mt-1 text-sm text-red-700">{l.errorMessage}</p>
                  )}
                </div>
              ))}
            </div>
          </div>
        );
      })()}

      {/* ── table ──────────────────────────────────────────────────────── */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h2 className="font-semibold text-slate-900">API Request History</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Showing {logs.length === 0 ? 0 : (page - 1) * PAGE_SIZE + 1}–
              {(page - 1) * PAGE_SIZE + logs.length} of {total.toLocaleString()} records
            </p>
          </div>
          <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600">
            Page {page} / {Math.max(totalPages, 1)}
          </span>
        </div>

        {logs.length === 0 ? (
          <div className="p-12 text-center">
            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-slate-100">
              <span className="text-xl text-slate-500">↗</span>
            </div>
            <p className="font-medium text-slate-700">No requests recorded yet</p>
            <p className="mt-1 text-sm text-slate-500">
              Call a monitored API to generate logs.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-left text-sm">
              <thead className="border-b border-slate-100 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-6 py-3">Request</th>
                  <th className="px-6 py-3">Method</th>
                  <th className="px-6 py-3">Status</th>
                  <th className="px-6 py-3">Duration</th>
                  <th className="px-6 py-3">IP Address</th>
                  <th className="px-6 py-3">Platform / Device</th>
                  <th className="px-6 py-3">Browser</th>
                  <th className="px-6 py-3">Country</th>
                  <th className="px-6 py-3">Server Error</th>
                  <th className="px-6 py-3">Time</th>
                </tr>
              </thead>
              <tbody>
                {logs.map((log, i) => (
                  <tr
                    key={log.id || i}
                    className={`border-b border-slate-100 last:border-0 hover:bg-slate-50 ${log.errorType ? "bg-red-50/40" : ""}`}
                  >
                    <td className="px-6 py-4">
                      <p className="max-w-[260px] truncate font-medium text-slate-900" title={log.path}>
                        {log.path || "—"}
                      </p>
                      {log.isDuplicate && (
                        <span className="mt-0.5 inline-block rounded-full bg-orange-100 px-2 py-0.5 text-[10px] font-semibold text-orange-700">
                          Duplicate{log.duplicateCount && log.duplicateCount > 1 ? ` ×${log.duplicateCount}` : ""}
                        </span>
                      )}
                    </td>
                    <td className="px-6 py-4">
                      <MethodBadge method={log.method || "—"} />
                    </td>
                    <td className="px-6 py-4">
                      <StatusBadge status={log.status} />
                    </td>
                    <td className="px-6 py-4">
                      <span className={durationClass(log.duration)}>
                        {Number.isFinite(log.duration) ? `${log.duration} ms` : "—"}
                      </span>
                    </td>
                    <td className="px-6 py-4">
                      <code className="rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-700">
                        {log.ip || "—"}
                      </code>
                    </td>
                    <td className="px-6 py-4">
                      <p className="text-xs font-medium text-slate-800">{log.platform || "—"}</p>
                      <p className="text-[10px] text-slate-500">{log.device || ""}</p>
                    </td>
                    <td className="px-6 py-4 text-xs text-slate-700">
                      {log.browser || "—"}
                    </td>
                    <td className="px-6 py-4 text-xs font-semibold text-slate-700">
                      {log.country && log.country !== "unknown" ? log.country : "—"}
                    </td>
                    <td className="px-6 py-4 max-w-[200px]">
                      {log.errorType ? (
                        <div>
                          <span className="inline-block rounded bg-red-100 px-2 py-0.5 text-[11px] font-bold text-red-700">
                            {log.errorType}
                          </span>
                          {log.errorMessage && (
                            <p className="mt-1 text-[11px] leading-4 text-red-600 line-clamp-2" title={log.errorMessage}>
                              {log.errorMessage}
                            </p>
                          )}
                        </div>
                      ) : (
                        <span className="text-xs text-slate-300">—</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-6 py-4 text-slate-600">
                      {formatTime(log.timestamp)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* ── pagination controls ──────────────────────────────────────── */}
        {totalPages > 1 && (
          <div className="flex items-center justify-between border-t border-slate-100 px-6 py-4">
            <button
              type="button"
              onClick={() => goTo(page - 1)}
              disabled={page <= 1 || refreshing}
              className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
            >
              ← Previous
            </button>

            {/* page numbers — show up to 7 around current */}
            <div className="flex items-center gap-1">
              {buildPageNumbers(page, totalPages).map((p, i) =>
                p === "…" ? (
                  <span key={`ellipsis-${i}`} className="px-2 text-slate-400">…</span>
                ) : (
                  <button
                    key={p}
                    type="button"
                    onClick={() => goTo(p as number)}
                    disabled={refreshing}
                    className={`min-w-[36px] rounded-lg px-3 py-2 text-sm font-semibold transition ${
                      p === page
                        ? "bg-slate-900 text-white"
                        : "border border-slate-200 text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    {p}
                  </button>
                ),
              )}
            </div>

            <button
              type="button"
              onClick={() => goTo(page + 1)}
              disabled={page >= totalPages || refreshing}
              className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Next →
            </button>
          </div>
        )}
      </div>

      {/* ── reset confirmation modal ────────────────────────────────────── */}
      {showResetConfirm && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="reset-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <h2 id="reset-title" className="text-lg font-semibold text-slate-900">
              Reset all agent data?
            </h2>
            <p className="mt-2 text-sm text-slate-600">This permanently deletes:</p>
            <ul className="mt-3 space-y-1 text-sm text-slate-700">
              {[
                "All request logs",
                "All investigations",
                "All issues",
                "Rate limit counters",
                "AI diagnosis cache",
              ].map((item) => (
                <li key={item} className="flex items-center gap-2">
                  <span className="text-red-500">✕</span> {item}
                </li>
              ))}
            </ul>
            <p className="mt-4 text-sm font-medium text-slate-800">
              The dashboard will be empty and ready for a fresh demo.
            </p>
            {resetError && (
              <p
                role="alert"
                className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
              >
                {resetError}
              </p>
            )}
            <div className="mt-6 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setShowResetConfirm(false)}
                disabled={resetting}
                className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void resetAllData()}
                disabled={resetting}
                className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {resetting ? "Resetting…" : "Yes, reset everything"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ── utility: build page number list with ellipsis ─────────────────────────
function buildPageNumbers(current: number, total: number): (number | "…")[] {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);

  const pages: (number | "…")[] = [];
  const delta = 2;
  const left = current - delta;
  const right = current + delta;

  pages.push(1);

  if (left > 2) pages.push("…");

  for (let p = Math.max(2, left); p <= Math.min(total - 1, right); p++) {
    pages.push(p);
  }

  if (right < total - 1) pages.push("…");

  pages.push(total);

  return pages;
}
