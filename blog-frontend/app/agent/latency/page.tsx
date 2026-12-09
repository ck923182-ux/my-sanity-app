"use client";
import { useCallback, useEffect, useState } from "react";

type LatencyRow = { path: string; method: string; p50: number; p95: number; p99: number; min: number; max: number; avg: number; sampleSize: number };
type TrafficBucket = { hour: string; requests: number; errors: number; avgDuration: number };

function Bar({ value, max, color }: { value: number; max: number; color: string }) {
  const pct = max > 0 ? Math.round((value / max) * 100) : 0;
  return (
    <div className="flex items-center gap-2">
      <span className="w-16 text-right tabular-nums text-sm font-semibold">{value}ms</span>
      <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-700">
        <div className={`h-full rounded-full ${color}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export default function LatencyPage() {
  const [percentiles, setPercentiles] = useState<LatencyRow[]>([]);
  const [traffic, setTraffic] = useState<TrafficBucket[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const [p, t] = await Promise.all([
        fetch("/api/agent/latency", { cache: "no-store" }).then((r) => r.json()) as Promise<{ success: boolean; percentiles: LatencyRow[] }>,
        fetch("/api/agent/traffic?hours=24", { cache: "no-store" }).then((r) => r.json()) as Promise<{ success: boolean; traffic: TrafficBucket[] }>,
      ]);
      setPercentiles(p.percentiles ?? []);
      setTraffic(t.traffic ?? []);
    } catch { /* keep last */ } finally { setLoading(false); }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const maxP99 = Math.max(...percentiles.map((r) => r.p99), 1);
  const maxReqs = Math.max(...traffic.map((b) => b.requests), 1);

  if (loading) return <div className="p-8 text-slate-500">Loading latency data...</div>;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Latency & Traffic</h1>
          <p className="mt-1 text-sm text-slate-500">P50 / P95 / P99 percentiles and hourly request volume.</p>
        </div>
        <button onClick={() => void load()} className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">Refresh</button>
      </div>

      {/* Traffic chart */}
      <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-700 dark:bg-slate-800">
        <h2 className="mb-4 font-semibold text-slate-900 dark:text-white">Hourly Traffic (last 24h)</h2>
        {traffic.length === 0 ? (
          <p className="text-sm text-slate-500">No traffic data yet.</p>
        ) : (
          <div className="flex items-end gap-1 h-32">
            {traffic.map((b, i) => {
              const h = maxReqs > 0 ? Math.round((b.requests / maxReqs) * 100) : 0;
              const errPct = b.requests > 0 ? Math.round((b.errors / b.requests) * 100) : 0;
              return (
                <div key={i} className="group relative flex-1 flex flex-col justify-end" title={`${b.hour.slice(11, 16)}: ${b.requests} req, ${b.errors} err, ${b.avgDuration}ms avg`}>
                  <div className="rounded-t" style={{ height: `${h}%`, background: errPct > 30 ? "#ef4444" : errPct > 10 ? "#f59e0b" : "#22c55e" }} />
                  <div className="absolute -top-6 left-1/2 -translate-x-1/2 hidden rounded bg-slate-900 px-2 py-1 text-[10px] text-white group-hover:block whitespace-nowrap">
                    {b.hour.slice(11, 16)} · {b.requests}req · {b.errors}err
                  </div>
                </div>
              );
            })}
          </div>
        )}
        <div className="mt-2 flex gap-4 text-xs text-slate-400">
          <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-emerald-500" /> &lt;10% errors</span>
          <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-amber-500" /> 10–30% errors</span>
          <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-red-500" /> &gt;30% errors</span>
        </div>
      </div>

      {/* Percentile table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800">
        <div className="border-b border-slate-200 px-6 py-4 dark:border-slate-700">
          <h2 className="font-semibold text-slate-900 dark:text-white">P50 / P95 / P99 Latency</h2>
          <p className="mt-0.5 text-xs text-slate-500">50% of requests finish at P50 or faster. 99% finish at P99 or faster.</p>
        </div>
        {percentiles.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">No latency data yet. Hit some API endpoints first.</div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-700">
            {percentiles.map((r, i) => (
              <div key={i} className="px-6 py-4">
                <div className="flex items-center justify-between gap-4 mb-3">
                  <div>
                    <code className="text-sm font-semibold text-slate-800 dark:text-slate-200">{r.path}</code>
                    <span className="ml-2 rounded bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-500 dark:bg-slate-700 dark:text-slate-400">{r.method}</span>
                  </div>
                  <span className="text-xs text-slate-400">{r.sampleSize} samples</span>
                </div>
                <div className="space-y-1.5">
                  <div className="flex items-center gap-3 text-xs text-slate-500">
                    <span className="w-8">P50</span>
                    <Bar value={r.p50} max={maxP99} color="bg-emerald-500" />
                  </div>
                  <div className="flex items-center gap-3 text-xs text-slate-500">
                    <span className="w-8">P95</span>
                    <Bar value={r.p95} max={maxP99} color={r.p95 >= 2000 ? "bg-red-500" : r.p95 >= 1000 ? "bg-amber-400" : "bg-blue-400"} />
                  </div>
                  <div className="flex items-center gap-3 text-xs text-slate-500">
                    <span className="w-8">P99</span>
                    <Bar value={r.p99} max={maxP99} color={r.p99 >= 2000 ? "bg-red-600" : r.p99 >= 1000 ? "bg-orange-500" : "bg-blue-600"} />
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
