/**
 * Demo API: Server Crash Simulator
 *
 * Public — no auth required. Monitored by the AI agent.
 *
 * Demonstrates how the agent captures server crashes with their
 * error type and message, so you can see WHY an endpoint failed —
 * not just that it returned a 500.
 *
 * Scenarios:
 *   ?scenario=memory   — Simulates out-of-memory / large data load crash
 *   ?scenario=timeout  — Simulates a database query that never returns
 *   ?scenario=type     — Simulates a TypeError (null dereference)
 *   ?scenario=range    — Simulates a RangeError (stack overflow / bad index)
 *   ?scenario=unhandled — Simulates an unexpected unhandled promise rejection
 */

import { withApiMonitoring } from "@/agent/runtime/api-monitor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = withApiMonitoring(async (request) => {
  const scenario = new URL(request.url).searchParams.get("scenario") ?? "memory";

  // All branches intentionally throw — the agent catches the crash,
  // records the error type + message, and stores status 500.

  if (scenario === "memory") {
    // Simulate loading 100,000 records into memory at once
    const hugeArray: Record<string, unknown>[] = [];
    for (let i = 0; i < 100_000; i++) {
      hugeArray.push({
        id: i,
        title: `Post ${i}`,
        content: "x".repeat(1000), // 1KB per record
        metadata: { views: i * 42, tags: ["tag1", "tag2", "tag3"] },
      });
    }
    // JSON.stringify of ~100MB will throw or timeout
    const serialized = JSON.stringify(hugeArray);
    throw new RangeError(
      `Heap limit exceeded while serializing ${hugeArray.length} records (${Math.round(serialized.length / 1024 / 1024)}MB). ` +
      `Use pagination — never load unbounded datasets into memory.`
    );
  }

  if (scenario === "timeout") {
    // Simulate a DB query that hangs — connection pool exhausted
    await new Promise<never>((_, reject) => {
      setTimeout(() => {
        reject(new Error(
          "Query timeout after 30000ms on table 'posts'. " +
          "Connection pool exhausted — 50/50 connections in use. " +
          "Missing index on 'created_at' column causes full table scan."
        ));
      }, 500); // short for demo, represents a 30s timeout
    });
  }

  if (scenario === "type") {
    // Simulate a null dereference — common in production
    const user = null as unknown as { profile: { name: string } };
    const _name = user.profile.name; // throws TypeError
    return Response.json({ name: _name });
  }

  if (scenario === "range") {
    // Simulate an invalid array access or recursion depth
    function infiniteRecursion(depth: number): number {
      return infiniteRecursion(depth + 1) + 1;
    }
    infiniteRecursion(0);
  }

  if (scenario === "unhandled") {
    // Simulate an unexpected error from a third-party service
    throw new Error(
      "Upstream service 'payment-processor' returned malformed JSON. " +
      "Expected object at root, got string. " +
      "Possible API version mismatch — check vendor changelog."
    );
  }

  // Default
  throw new Error(
    `Unknown crash scenario '${scenario}'. ` +
    `Available: memory, timeout, type, range, unhandled`
  );
});
