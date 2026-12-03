"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";

type Investigation = {
  id: string;
  apiPath: string;
  createdAt: number;
  status: "processing" | "completed" | "failed";
  taskId?: string;
  sourceAnalysis?: {
    filePath?: string;
    runtime?: { duration: number; status: number } | null;
    bottleneck?: { name: string; duration: number; percentage: number } | null;
    developerRecommendation?: {
      priority: "high" | "medium" | "low";
      title: string;
    } | null;
  };
  ai?: {
    rootCause: string;
    recommendation: string;
  } | null;
};

type InvestigationsResponse = {
  success: boolean;
  total: number;
  investigations: Investigation[];
};

const statusStyles: Record<Investigation["status"], string> = {
  completed:  "bg-emerald-100 text-emerald-700",
  processing: "bg-blue-100 text-blue-700",
  failed:     "bg-red-100 text-red-700",
};

const priorityStyles = {
  high:   "bg-red-100 text-red-700",
  medium: "bg-amber-100 text-amber-700",
  low:    "bg-slate-100 text-slate-600",
};

export default function InvestigationsPage() {
  const router = useRouter();
  const [data, setData] = useState<InvestigationsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/agent/investigations", { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as InvestigationsResponse;
      if (!json.success) throw new Error("Failed to load investigations.");
      setData(json);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const id = setInterval(() => void load(), 10_000);
    return () => clearInterval(id);
  }, [load]);

  const investigations = data?.investigations ?? [];

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-8 w-48 animate-pulse rounded bg-slate-200" />
        {[1, 2, 3].map((i) => (
          <div key={i} className="h-24 animate-pulse rounded-xl bg-slate-200" />
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
            Investigation History
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            All AI-powered investigations triggered automatically or manually.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
            {data?.total ?? 0} total
          </span>
          <button
            type="button"
            onClick={() => void load()}
            className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {/* Summary cards */}
      <div className="grid gap-4 sm:grid-cols-3">
        {[
          { label: "Completed", count: investigations.filter((i) => i.status === "completed").length, color: "text-emerald-600" },
          { label: "Processing", count: investigations.filter((i) => i.status === "processing").length, color: "text-blue-600" },
          { label: "Failed", count: investigations.filter((i) => i.status === "failed").length, color: "text-red-600" },
        ].map((s) => (
          <div key={s.label} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-800">
            <p className="text-sm text-slate-500 dark:text-slate-400">{s.label}</p>
            <p className={`mt-1 text-3xl font-bold tabular-nums ${s.color}`}>{s.count}</p>
          </div>
        ))}
      </div>

      {/* List */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-700 dark:bg-slate-800">
        <div className="border-b border-slate-200 px-6 py-4 dark:border-slate-700">
          <h2 className="font-semibold text-slate-900 dark:text-white">All Investigations</h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">Auto-refreshes every 10 seconds</p>
        </div>

        {investigations.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-xl dark:bg-slate-700">
              ⌕
            </div>
            <p className="font-medium text-slate-700 dark:text-slate-300">No investigations yet</p>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Trigger one from the Overview dashboard or wait for the agent to auto-investigate.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-700">
            {investigations.map((inv) => {
              const bottleneck = inv.sourceAnalysis?.bottleneck;
              const rec        = inv.sourceAnalysis?.developerRecommendation;
              const runtime    = inv.sourceAnalysis?.runtime;

              return (
                <div key={inv.id} className="flex flex-col gap-4 p-5 hover:bg-slate-50 dark:hover:bg-slate-700/50 lg:flex-row lg:items-start lg:justify-between">
                  <div className="min-w-0 flex-1">
                    {/* Path + badges */}
                    <div className="flex flex-wrap items-center gap-2">
                      <code className="break-all text-sm font-semibold text-slate-800 dark:text-slate-200">
                        {inv.apiPath}
                      </code>
                      <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${statusStyles[inv.status]}`}>
                        {inv.status}
                      </span>
                      {rec?.priority && (
                        <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold uppercase ${priorityStyles[rec.priority]}`}>
                          {rec.priority}
                        </span>
                      )}
                    </div>

                    {/* Meta row */}
                    <div className="mt-2 flex flex-wrap gap-5 text-xs text-slate-500 dark:text-slate-400">
                      <span>Created {new Date(inv.createdAt).toLocaleString()}</span>
                      {runtime && <span>Duration: <strong className="text-slate-700 dark:text-slate-300">{runtime.duration} ms</strong></span>}
                      {runtime && <span>HTTP: <strong className="text-slate-700 dark:text-slate-300">{runtime.status}</strong></span>}
                      {bottleneck && (
                        <span>
                          Bottleneck: <strong className="text-slate-700 dark:text-slate-300">{bottleneck.name}</strong>
                          {" "}({bottleneck.percentage}%)
                        </span>
                      )}
                    </div>

                    {/* AI root cause preview */}
                    {inv.ai?.rootCause && (
                      <p className="mt-2 line-clamp-2 text-xs text-slate-600 dark:text-slate-400">
                        {inv.ai.rootCause}
                      </p>
                    )}

                    {/* Source file */}
                    {inv.sourceAnalysis?.filePath && (
                      <p className="mt-1 font-mono text-[11px] text-slate-400 dark:text-slate-500">
                        {inv.sourceAnalysis.filePath}
                      </p>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => router.push(`/agent/investigations/${inv.id}`)}
                    className="shrink-0 rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50 dark:border-slate-600 dark:text-slate-300 dark:hover:bg-slate-700"
                  >
                    View details →
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
