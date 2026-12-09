"use client";
import { useCallback, useEffect, useState } from "react";

type CallerRow = { ip: string; country: string; platform: string; browser: string; count: number };
type StatusRow = { status: number; count: number };
type RequestLog = { id: string; path: string; method: string; status: number; duration: number; timestamp: number; ip?: string; platform?: string; browser?: string; errorType?: string; errorMessage?: string };
type Detail = { path: string; method: string; recentLogs: RequestLog[]; callers: CallerRow[]; statusBreakdown: StatusRow[] };
type StatsRow = { path: string; method: string };

export default function ExplorerPage() {
  const [endpoints, setEndpoints] = useState<StatsRow[]>([]);
  const [selected, setSelected] = useState<{ path: string; method: string } | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [loading, setLoading] = useState(false);

  // Load endpoint list from stats
  useEffect(() => {
    void fetch("/api/agent/stats", { cache: "no-store" })
      .then((r) => r.json())
      .then((d: { stats?: StatsRow[] }) => setEndpoints(d.stats ?? []));
  }, []);

  const loadDetail = useCallback(async (path: string, method: string) => {
    setLoading(true);
    setSelected({ path, method });
    try {
      const r = await fetch(`/api/agent/endpoint?path=${encodeURIComponent(path)}&method=${encodeURIComponent(method)}`, { cache: "no-store" });
      const d = await r.json() as { success: boolean; detail?: Detail };
      setDetail(d.detail ?? null);
    } catch { setDetail(null); } finally { setLoading(false); }
  }, []);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Endpoint Explorer</h1>
        <p className="mt-1 text-sm text-slate-500">Deep-dive into any monitored endpoint — callers, status breakdown, recent logs.</p>
      </div>

      <div className="flex flex-col gap-6 lg:flex-row">
        {/* Left — endpoint list */}
        <div className="w-full lg:w-64 shrink-0">
          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden dark:border-slate-700 dark:bg-slate-800">
            <div className="border-b border-slate-200 px-4 py-3 dark:border-slate-700">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Monitored Endpoints</p>
            </div>
            {endpoints.length === 0 ? (
              <p className="p-4 text-xs text-slate-400">No endpoints yet.</p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-700">
                {endpoints.map((e, i) => (
                  <button key={i} type="button" onClick={() => void loadDetail(e.path, e.method)}
                    className={`w-full text-left px-4 py-3 transition hover:bg-slate-50 dark:hover:bg-slate-700 ${selected?.path === e.path && selected.method === e.method ? "bg-slate-100 dark:bg-slate-700" : ""}`}>
                    <p className="truncate font-mono text-xs text-slate-700 dark:text-slate-300">{e.path}</p>
                    <span className="mt-0.5 inline-block rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-500 dark:bg-slate-700 dark:text-slate-400">{e.method}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right — detail */}
        <div className="flex-1 min-w-0">
          {!selected && (
            <div className="rounded-xl border border-dashed border-slate-300 p-12 text-center text-slate-400 dark:border-slate-600">
              Select an endpoint from the left to explore it.
            </div>
          )}

          {loading && <div className="p-8 text-slate-500">Loading...</div>}

          {!loading && detail && (
            <div className="space-y-5">
              {/* Status breakdown */}
              <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-800">
                <h3 className="mb-3 font-semibold text-slate-900 dark:text-white">Status Breakdown</h3>
                <div className="flex flex-wrap gap-2">
                  {detail.statusBreakdown.map((s) => (
                    <div key={s.status} className={`rounded-lg px-4 py-2 text-center ${s.status >= 500 ? "bg-red-50 dark:bg-red-900/20" : s.status >= 400 ? "bg-amber-50 dark:bg-amber-900/20" : "bg-emerald-50 dark:bg-emerald-900/20"}`}>
                      <p className={`text-lg font-bold tabular-nums ${s.status >= 500 ? "text-red-600" : s.status >= 400 ? "text-amber-600" : "text-emerald-600"}`}>{s.status}</p>
                      <p className="text-xs text-slate-500">{s.count} calls</p>
                    </div>
                  ))}
                </div>
              </div>

              {/* Top callers */}
              <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-800">
                <h3 className="mb-3 font-semibold text-slate-900 dark:text-white">Top Callers</h3>
                <div className="space-y-2">
                  {detail.callers.slice(0, 8).map((c, i) => (
                    <div key={i} className="flex items-center justify-between gap-3 rounded-lg bg-slate-50 px-4 py-2 dark:bg-slate-700">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <code className="font-semibold text-slate-700 dark:text-slate-300">{c.ip}</code>
                        <span className="text-slate-400">{c.country}</span>
                        <span className="text-slate-400">{c.platform}</span>
                        <span className="text-slate-400">{c.browser}</span>
                      </div>
                      <span className="shrink-0 rounded-full bg-slate-200 px-2.5 py-0.5 text-xs font-semibold text-slate-700 dark:bg-slate-600 dark:text-slate-200">{c.count}×</span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Recent logs */}
              <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800">
                <div className="border-b border-slate-200 px-5 py-3 dark:border-slate-700">
                  <h3 className="font-semibold text-slate-900 dark:text-white">Recent Requests</h3>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-100 bg-slate-50 text-[11px] uppercase tracking-wide text-slate-400 dark:border-slate-700 dark:bg-slate-900">
                      <tr>
                        <th className="px-4 py-3">Status</th>
                        <th className="px-4 py-3">Duration</th>
                        <th className="px-4 py-3">IP</th>
                        <th className="px-4 py-3">Platform</th>
                        <th className="px-4 py-3">Error</th>
                        <th className="px-4 py-3">Time</th>
                        <th className="px-4 py-3">Correlation ID</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                      {detail.recentLogs.slice(0, 20).map((l) => (
                        <tr key={l.id} className={`hover:bg-slate-50 dark:hover:bg-slate-700/40 ${l.errorType ? "bg-red-50/40 dark:bg-red-900/10" : ""}`}>
                          <td className="px-4 py-3">
                            <span className={`rounded px-2 py-0.5 font-bold ${l.status >= 500 ? "bg-red-100 text-red-700" : l.status >= 400 ? "bg-amber-100 text-amber-700" : "bg-emerald-100 text-emerald-700"}`}>{l.status}</span>
                          </td>
                          <td className="px-4 py-3 tabular-nums">{l.duration}ms</td>
                          <td className="px-4 py-3 font-mono">{l.ip ?? "—"}</td>
                          <td className="px-4 py-3">{l.platform ?? "—"}</td>
                          <td className="px-4 py-3 max-w-[160px]">
                            {l.errorType ? <span className="rounded bg-red-100 px-1.5 py-0.5 font-bold text-red-700 dark:bg-red-900 dark:text-red-400">{l.errorType}</span> : <span className="text-slate-300">—</span>}
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">{new Date(l.timestamp).toLocaleTimeString()}</td>
                          <td className="px-4 py-3 font-mono text-[10px] text-slate-400 max-w-[120px] truncate" title={l.id}>{l.id}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
