"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

const navigation = [
  { name: "Overview",          href: "/agent",               icon: "▦" },
  { name: "API Health",        href: "/agent/stats",         icon: "◉" },
  { name: "Request Logs",      href: "/agent/logs",          icon: "≡" },
  { name: "Latency & Traffic", href: "/agent/latency",       icon: "◷" },
  { name: "Endpoint Explorer", href: "/agent/explorer",      icon: "⊙" },
  { name: "AI Diagnosis",      href: "/agent/health-ai",     icon: "✦" },
  { name: "Issues",            href: "/agent/issues",        icon: "⚑" },
  { name: "Investigations",    href: "/agent/investigations", icon: "⌕" },
  { name: "Security Center",   href: "/agent/security",      icon: "🔐" },
  { name: "Audit Logs",        href: "/agent/audit",         icon: "📋" },
];

type SystemHealth = "healthy" | "warning" | "critical" | "unknown";

function useLiveHealth(): SystemHealth {
  const [health, setHealth] = useState<SystemHealth>("unknown");

  useEffect(() => {
    async function check() {
      try {
        const res = await fetch("/api/agent/stats", { cache: "no-store" });
        if (!res.ok) return;
        const data = await res.json() as { stats?: { health: string }[] };
        const statuses = data.stats?.map((s) => s.health) ?? [];
        if (statuses.includes("critical")) setHealth("critical");
        else if (statuses.includes("warning")) setHealth("warning");
        else if (statuses.length > 0) setHealth("healthy");
      } catch {
        // keep last known
      }
    }

    void check();
    const id = setInterval(() => void check(), 10_000);
    return () => clearInterval(id);
  }, []);

  return health;
}

const healthConfig: Record<SystemHealth, { dot: string; label: string; sub: string }> = {
  critical: { dot: "bg-red-500",     label: "Critical Issue",       sub: "Immediate attention needed" },
  warning:  { dot: "bg-amber-400",   label: "Warning Detected",     sub: "Review API health" },
  healthy:  { dot: "bg-emerald-400", label: "All Systems Healthy",  sub: "API monitoring is active" },
  unknown:  { dot: "bg-slate-400",   label: "Agent Online",         sub: "Connecting..." },
};

export function AgentSidebar() {
  const pathname = usePathname();
  const health = useLiveHealth();
  const hc = healthConfig[health];

  return (
    <aside className="hidden w-64 shrink-0 border-r border-slate-800 bg-slate-950 text-white lg:block">
      <div className="sticky top-0 flex h-screen flex-col">

        {/* Logo */}
        <div className="border-b border-slate-800 px-6 py-5">
          <Link href="/agent" className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-white text-sm font-bold text-slate-950">
              AI
            </div>
            <div>
              <div className="text-sm font-semibold">Agent</div>
              <div className="text-xs text-slate-400">API Intelligence</div>
            </div>
          </Link>
        </div>

        {/* Navigation */}
        <nav className="flex-1 overflow-y-auto px-3 py-6">
          <p className="mb-3 px-3 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Monitoring
          </p>

          <div className="space-y-1">
            {navigation.map((item) => {
              const isActive =
                item.href === "/agent"
                  ? pathname === "/agent"
                  : pathname.startsWith(item.href);

              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition ${
                    isActive
                      ? "bg-white text-slate-950 font-semibold"
                      : "text-slate-300 hover:bg-slate-800 hover:text-white"
                  }`}
                >
                  <span className="w-5 text-center text-base">{item.icon}</span>
                  <span>{item.name}</span>
                </Link>
              );
            })}
          </div>

          <div className="my-6 border-t border-slate-800" />

          <p className="mb-3 px-3 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            System
          </p>

          <div className="rounded-lg bg-slate-900 px-3 py-2.5">
            <div className="flex items-center gap-2">
              <span className={`relative flex h-2.5 w-2.5`}>
                <span className={`animate-ping absolute inline-flex h-full w-full rounded-full ${hc.dot} opacity-60`} />
                <span className={`relative inline-flex h-2.5 w-2.5 rounded-full ${hc.dot}`} />
              </span>
              <span className="text-xs font-semibold text-slate-200">{hc.label}</span>
            </div>
            <p className="mt-1 pl-4 text-[11px] text-slate-500">{hc.sub}</p>
          </div>
        </nav>

        {/* Bottom — user info */}
        <div className="border-t border-slate-800 p-4">
          <Link
            href="/"
            className="flex items-center gap-2 rounded-lg px-2 py-2 text-xs text-slate-400 hover:bg-slate-800 hover:text-slate-200 transition"
          >
            <span>←</span>
            <span>Back to site</span>
          </Link>
        </div>
      </div>
    </aside>
  );
}

// ── Mobile nav ─────────────────────────────────────────────────────────────

export function AgentMobileNav() {
  const pathname = usePathname();

  return (
    <nav
      className="lg:hidden border-b border-slate-200 bg-white px-4 py-2"
      aria-label="Mobile navigation"
    >
      <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-none">
        {navigation.map((item) => {
          const isActive =
            item.href === "/agent"
              ? pathname === "/agent"
              : pathname.startsWith(item.href);

          return (
            <Link
              key={item.href}
              href={item.href}
              className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-medium transition whitespace-nowrap ${
                isActive
                  ? "bg-slate-900 text-white"
                  : "border border-slate-200 text-slate-600 hover:bg-slate-50"
              }`}
            >
              {item.icon} {item.name}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
