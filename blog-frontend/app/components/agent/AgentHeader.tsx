"use client";

import { useEffect, useState } from "react";

export function AgentHeader() {
  const [dark, setDark] = useState(false);

  // Persist preference and apply class to <html>
  useEffect(() => {
    const stored = localStorage.getItem("agent-theme");
    if (stored === "dark") {
      document.documentElement.classList.add("dark");
      setDark(true);
    }
  }, []);

  function toggle() {
    const next = !dark;
    setDark(next);
    if (next) {
      document.documentElement.classList.add("dark");
      localStorage.setItem("agent-theme", "dark");
    } else {
      document.documentElement.classList.remove("dark");
      localStorage.setItem("agent-theme", "light");
    }
  }

  return (
    <header className="border-b border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
      <div className="flex min-h-16 items-center justify-between px-4 lg:px-8">
        <div>
          <h1 className="text-lg font-semibold text-slate-900 dark:text-white">
            Agent Dashboard
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            API monitoring and AI diagnostics
          </p>
        </div>

        <div className="flex items-center gap-3">
          {/* Dark mode toggle */}
          <button
            type="button"
            onClick={toggle}
            aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
          >
            {dark ? "☀" : "🌙"}
          </button>

          {/* System status */}
          <div className="flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 dark:border-emerald-800 dark:bg-emerald-900/30">
            <span className="h-2 w-2 rounded-full bg-emerald-500" />
            <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
              System Online
            </span>
          </div>
        </div>
      </div>
    </header>
  );
}
