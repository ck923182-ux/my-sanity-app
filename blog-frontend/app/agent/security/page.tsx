"use client";
import { useCallback, useEffect, useState } from "react";

type ErrorFingerprint = {
  errorType: string; errorMessage: string; path: string;
  method: string; occurrences: number; firstSeen: number; lastSeen: number;
};
type SecurityAlert = {
  id: string; apiPath: string; investigationId: string;
  findings: { pattern: string; line: number; description: string }[];
  resolvedAt?: number; createdAt: number;
};
type SecurityResponse = {
  success: boolean;
  alerts: SecurityAlert[];
  errorFingerprints: ErrorFingerprint[];
  summary: { openAlerts: number; uniqueErrors: number; totalCrashes: number };
};

export default function SecurityPage() {
  const [data, setData] = useState<SecurityResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<"alerts" | "errors">("alerts");

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/agent/security", { cache: "no-store" });
      setData(await r.json() as SecurityResponse);
    } catch { /* keep last */ } finally { setLoading(false); }
  }, []);

  useEffect(() => { void load(); }, [load]);

  if (loading) return <div className="p-8 text-slate-500">Loading security center...</div>;

  const { summary, alerts, errorFingerprints } = data ?? { summary: { openAlerts: 0, uniqueErrors: 0, totalCrashes: 0 }, alerts: [], errorFingerprints: [] };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Security Center</h1>
          <p className="mt-1 text-sm text-slate-500">Secret detection, error fingerprinting, and security alerts.</p>
        </div>
        <button onClick={() => void load()} className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">Refresh</button>
      </div>

      {/* Summary */}
      <div className="grid gap-4 sm:grid-cols-3">
        {[
          { label: "Open Security Alerts", value: summary.openAlerts, color: summary.openAlerts > 0 ? "text-red-600" : "text-emerald-600" },
          { label: "Unique Error Types", value: summary.uniqueErrors, color: "text-amber-600" },
          { label: "Total Crashes", value: summary.totalCrashes, color: "text-slate-700 dark:text-slate-300" },
        ].map((s) => (
          <div key={s.label} className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-800">
            <p className="text-sm text-slate-500 dark:text-slate-400">{s.label}</p>
            <p className={`mt-1 text-3xl font-bold tabular-nums ${s.color}`}>{s.value}</p>
          </div>
        ))}
      </div>

      {/* Tabs */}
      <div className="flex gap-2 border-b border-slate-200 dark:border-slate-700">
        {(["alerts", "errors"] as const).map((t) => (
          <button key={t} onClick={() => setTab(t)}
            className={`px-4 py-2 text-sm font-medium transition border-b-2 -mb-px ${tab === t ? "border-slate-900 text-slate-900 dark:border-white dark:text-white" : "border-transparent text-slate-500 hover:text-slate-700"}`}>
            {t === "alerts" ? `Security Alerts (${alerts.length})` : `Error Fingerprints (${errorFingerprints.length})`}
          </button>
        ))}
      </div>

      {tab === "alerts" && (
        <div className="space-y-3">
          {alerts.length === 0 ? (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-8 text-center dark:border-emerald-800 dark:bg-emerald-900/20">
              <p className="text-emerald-700 font-medium dark:text-emerald-400">✅ No security alerts detected</p>
              <p className="mt-1 text-sm text-emerald-600 dark:text-emerald-500">No hardcoded credentials found in investigated endpoints.</p>
            </div>
          ) : alerts.map((a) => (
            <div key={a.id} className="rounded-xl border border-red-200 bg-red-50 p-5 dark:border-red-800 dark:bg-red-900/20">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <span className="rounded-full bg-red-100 px-2.5 py-1 text-xs font-bold text-red-700 dark:bg-red-900 dark:text-red-400">🔐 CRITICAL</span>
                  <code className="ml-2 text-sm font-semibold text-red-900 dark:text-red-300">{a.apiPath}</code>
                </div>
                <span className="text-xs text-red-500">{new Date(a.createdAt).toLocaleString()}</span>
              </div>
              <div className="mt-3 space-y-2">
                {a.findings.map((f, i) => (
                  <div key={i} className="rounded-lg border border-red-200 bg-white p-3 dark:border-red-800 dark:bg-slate-800">
                    <div className="flex items-center gap-2">
                      <span className="rounded bg-red-100 px-2 py-0.5 text-xs font-bold text-red-700 dark:bg-red-900 dark:text-red-400">{f.pattern}</span>
                      <span className="text-xs text-slate-500">Line {f.line}</span>
                    </div>
                    <p className="mt-1 text-xs text-red-700 dark:text-red-400">{f.description}</p>
                  </div>
                ))}
              </div>
              <a href={`/agent/investigations/${a.investigationId}`} className="mt-3 inline-block text-xs font-semibold text-red-700 underline dark:text-red-400">View investigation →</a>
            </div>
          ))}
        </div>
      )}

      {tab === "errors" && (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800">
          {errorFingerprints.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">No server errors recorded yet.</div>
          ) : (
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-100 bg-slate-50 text-xs uppercase tracking-wide text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400">
                <tr>
                  <th className="px-5 py-3">Error Type</th>
                  <th className="px-5 py-3">Endpoint</th>
                  <th className="px-5 py-3">Message</th>
                  <th className="px-5 py-3">Occurrences</th>
                  <th className="px-5 py-3">Last Seen</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                {errorFingerprints.map((f, i) => (
                  <tr key={i} className="hover:bg-slate-50 dark:hover:bg-slate-700/50">
                    <td className="px-5 py-4">
                      <span className="rounded bg-red-100 px-2 py-0.5 text-xs font-bold text-red-700 dark:bg-red-900 dark:text-red-400">{f.errorType}</span>
                    </td>
                    <td className="px-5 py-4 font-mono text-xs text-slate-700 dark:text-slate-300">{f.method} {f.path}</td>
                    <td className="px-5 py-4 max-w-xs">
                      <p className="truncate text-xs text-slate-600 dark:text-slate-400" title={f.errorMessage}>{f.errorMessage || "—"}</p>
                    </td>
                    <td className="px-5 py-4 font-semibold tabular-nums text-red-600">{f.occurrences}</td>
                    <td className="px-5 py-4 text-xs text-slate-500">{new Date(f.lastSeen).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
}
