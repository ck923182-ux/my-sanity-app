"use client";
import { useCallback, useEffect, useState } from "react";

type AuditLog = {
  id: string; action: string; actorId: string; actorEmail: string;
  targetType?: string; targetId?: string; detail: string; ip?: string; timestamp: number;
};

const ACTION_COLOR: Record<string, string> = {
  "login": "bg-emerald-100 text-emerald-700",
  "investigation.start": "bg-blue-100 text-blue-700",
  "investigation.complete": "bg-purple-100 text-purple-700",
  "security.secret_detected": "bg-red-100 text-red-700",
  "data.reset": "bg-orange-100 text-orange-700",
  "notification.sent": "bg-teal-100 text-teal-700",
};

export default function AuditPage() {
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/agent/audit", { cache: "no-store" });
      const d = await r.json() as { success: boolean; logs: AuditLog[] };
      setLogs(d.logs ?? []);
    } catch { /* keep last */ } finally { setLoading(false); }
  }, []);

  useEffect(() => { void load(); }, [load]);

  if (loading) return <div className="p-8 text-slate-500">Loading audit logs...</div>;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Audit Logs</h1>
          <p className="mt-1 text-sm text-slate-500">Record of all system and user actions.</p>
        </div>
        <button onClick={() => void load()} className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">Refresh</button>
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800">
        {logs.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">No audit events yet. Events are logged when investigations start, issues change status, and data is reset.</div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-700">
            {logs.map((l) => (
              <div key={l.id} className="flex flex-col gap-1 px-5 py-4 sm:flex-row sm:items-center sm:justify-between hover:bg-slate-50 dark:hover:bg-slate-700/40">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold ${ACTION_COLOR[l.action] ?? "bg-slate-100 text-slate-600"}`}>
                    {l.action}
                  </span>
                  <span className="text-sm text-slate-700 dark:text-slate-300 truncate">{l.detail}</span>
                  {l.ip && <code className="text-[11px] text-slate-400">{l.ip}</code>}
                </div>
                <div className="flex shrink-0 items-center gap-3 text-xs text-slate-400">
                  <span>{l.actorEmail === "agent@system" ? "🤖 System" : l.actorEmail}</span>
                  <span>{new Date(l.timestamp).toLocaleString()}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
