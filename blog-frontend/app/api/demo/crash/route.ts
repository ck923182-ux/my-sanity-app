/**
 * Demo API: Server Crash — Shows automatic error capture
 *
 * This endpoint intentionally throws to demonstrate that
 * withApiMonitoring automatically captures:
 *   - errorType  (RangeError, TypeError, Error...)
 *   - errorMessage (the actual crash reason)
 *   - Triggers AI investigation after 3+ crashes
 *
 * Public — no auth required.
 *
 * ?scenario=memory    — RangeError: loading 100k records
 * ?scenario=timeout   — Error: DB connection pool exhausted
 * ?scenario=type      — TypeError: null dereference
 * ?scenario=unhandled — Error: malformed upstream response
 */

import { NextResponse } from "next/server";
import { withApiMonitoring } from "@/agent/runtime/api-monitor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = withApiMonitoring(async (request, _ctx, operations) => {

  const scenario = new URL(request.url).searchParams.get("scenario") ?? "memory";

  if (scenario === "memory") {
    await operations!.measure("db.records.loadAll", async () => {
      const records: Record<string, unknown>[] = [];
      for (let i = 0; i < 100_000; i++) {
        records.push({ id: i, data: "x".repeat(1000) });
      }
      throw new RangeError(
        `Heap limit exceeded: attempted to serialize ${records.length} records (~100MB). ` +
        `Use pagination — never load unbounded datasets into memory.`
      );
    });
  }

  if (scenario === "timeout") {
    await operations!.measure("db.query.fetchUsers", async () => {
      await new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error(
          "Query timeout after 30000ms. Connection pool exhausted (50/50 in use). " +
          "Missing index on created_at column causes full table scan."
        )), 500)
      );
    });
  }

  if (scenario === "type") {
    await operations!.measure("db.user.getProfile", async () => {
      const user = null as unknown as { profile: { name: string } };
      return user.profile.name; // TypeError: Cannot read properties of null
    });
  }

  // default / unhandled
  throw new Error(
    "Upstream payment service returned malformed JSON. " +
    "Expected object at root, got string. API version mismatch."
  );

  // This line is never reached — TypeScript needs a return
  return NextResponse.json({});
});
