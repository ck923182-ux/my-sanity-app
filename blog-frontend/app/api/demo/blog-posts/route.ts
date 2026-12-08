/**
 * Demo API: Blog Posts — Real Database Queries
 *
 * This is a REAL API endpoint that hits the actual Neon PostgreSQL database.
 * It demonstrates exactly what withApiMonitoring does when added to any
 * production API endpoint:
 *
 *   - Logs every request (IP, platform, browser, duration)
 *   - Records operation timings (how long each DB query takes)
 *   - Captures server crashes with error type + message
 *   - Triggers automatic AI investigation when errors accumulate
 *
 * Public — no auth required. All scenarios work without login.
 *
 * Scenarios:
 *   ?scenario=normal      — Fetches real rows from api_request_logs table
 *   ?scenario=slow        — Runs the same query with an artificial delay
 *   ?scenario=crash       — Runs a query that intentionally crashes (bad SQL)
 *   ?scenario=null-crash  — Crashes via null dereference on DB result
 *   ?scenario=overload     — Loads all 5000 rows at once into memory
 */

import { NextResponse } from "next/server";
import { withApiMonitoring } from "@/agent/runtime/api-monitor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = withApiMonitoring(async (request, _ctx, operations) => {
  const scenario = new URL(request.url).searchParams.get("scenario") ?? "normal";

  // Import postgres here so it only connects when this route is called
  const { postgres } = await import("@/agent/runtime/postgres");

  if (scenario === "normal") {
    // Real query: count how many API logs exist per path
    const rows = await operations!.measure("db.query.log_summary", async () => {
      const result = await postgres.query(`
        SELECT path, COUNT(*) as call_count, AVG(duration) as avg_duration
        FROM api_request_logs
        GROUP BY path
        ORDER BY call_count DESC
        LIMIT 10
      `);
      return result.rows;
    });

    return NextResponse.json({
      success: true,
      scenario,
      message: "Fetched real data from api_request_logs table.",
      rows,
    });
  }

  if (scenario === "slow") {
    // Real slow query: artificial delay + DB round-trip
    const rows = await operations!.measure("db.query.slow_with_delay", async () => {
      // pg_sleep runs inside the DB — real server-side delay
      const result = await postgres.query(`
        SELECT pg_sleep(2), path, status, duration
        FROM api_request_logs
        ORDER BY timestamp DESC
        LIMIT 5
      `);
      return result.rows;
    });

    return NextResponse.json({
      success: true,
      scenario,
      message: "Slow DB query completed (2s pg_sleep + data fetch).",
      rows,
    });
  }

  if (scenario === "crash") {
    // This throws a real PostgreSQL error — invalid column name
    // The error propagates out of the handler, withApiMonitoring catches it,
    // stores errorType="error" + errorMessage="column X does not exist",
    // and triggers automatic investigation.
    await operations!.measure("db.query.invalid", async () => {
      await postgres.query(`
        SELECT nonexistent_column_xyz FROM api_request_logs LIMIT 1
      `);
    });

    return NextResponse.json({ success: true });
  }

  if (scenario === "null-crash") {
    // Fetches a row then dereferences a null field — classic production bug
    const result = await operations!.measure("db.query.user_lookup", async () => {
      return await postgres.query(`
        SELECT id, path, user_agent FROM api_request_logs
        WHERE user_agent IS NULL
        LIMIT 1
      `);
    });

    // This throws TypeError if the row exists but we try to access
    // a property that doesn't exist on the result
    const row = result.rows[0] as { id: string; metadata: { owner: string } } | undefined;

    // Intentional null dereference — simulates forgetting to check for null
    const owner = row!.metadata.owner;

    return NextResponse.json({ success: true, owner });
  }

  if (scenario === "overload") {
    // Loads ALL logs into memory — simulates missing LIMIT clause
    const rows = await operations!.measure("db.query.load_all_no_limit", async () => {
      const result = await postgres.query(`
        SELECT * FROM api_request_logs ORDER BY timestamp DESC
      `);
      // Simulate heavy processing of each row in memory
      return result.rows.map((r: Record<string, unknown>) => ({
        ...r,
        processed: true,
        computedField: JSON.stringify(r).repeat(10), // 10x data inflation
      }));
    });

    return NextResponse.json({
      success: true,
      scenario,
      message: `Loaded ${rows.length} rows without LIMIT — memory pressure risk.`,
      rowCount: rows.length,
    });
  }

  return NextResponse.json(
    {
      success: false,
      message: `Unknown scenario. Use: normal, slow, crash, null-crash, overload`,
    },
    { status: 400 },
  );
});
