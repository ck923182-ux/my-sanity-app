/**
 * Demo API: Search Service
 *
 * Simulates a full-text search API with index queries,
 * result ranking, and facet aggregation. Search APIs are
 * a common source of N+1 query problems and missing indexes.
 *
 * Monitored by the AI agent via withApiMonitoring.
 */

import { NextResponse } from "next/server";
import { withApiMonitoring } from "@/agent/runtime/api-monitor";
import { authorizeAdminApi } from "@/auth/guards";

const RESULTS = [
  { id: "1", title: "Next.js Performance Guide", score: 0.98, type: "post" },
  { id: "2", title: "TypeScript Best Practices", score: 0.91, type: "post" },
  { id: "3", title: "React Server Components", score: 0.87, type: "post" },
];

async function simulateIndexQuery(ms: number) {
  await new Promise((r) => setTimeout(r, ms));
}

async function simulateRanking(ms: number) {
  await new Promise((r) => setTimeout(r, ms));
}

async function simulateFacetAggregation(ms: number) {
  await new Promise((r) => setTimeout(r, ms));
}

export const GET = withApiMonitoring(async (request, _ctx, operations) => {
  const authError = await authorizeAdminApi();
  if (authError) return authError;

  const url = new URL(request.url);
  const scenario = url.searchParams.get("scenario") ?? "normal";
  const q = url.searchParams.get("q") ?? "nextjs";

  try {
    if (scenario === "slow") {
      // Full table scan — missing search index
      const results = await operations!.measure("search.index.query", async () => {
        await simulateIndexQuery(2800);
        return RESULTS;
      });

      const ranked = await operations!.measure("search.ranking", async () => {
        await simulateRanking(600);
        return results;
      });

      await operations!.measure("search.facets.aggregate", async () => {
        await simulateFacetAggregation(400);
      });

      return NextResponse.json({ success: true, results: ranked, total: ranked.length, query: q });
    }

    if (scenario === "failure") {
      await operations!.measure("search.index.query", async () => {
        await simulateIndexQuery(120);
      });

      return NextResponse.json(
        { success: false, message: "Search index is currently rebuilding. Try again in 30 seconds." },
        { status: 503 },
      );
    }

    // Normal
    const results = await operations!.measure("search.index.query", async () => {
      await simulateIndexQuery(85);
      return RESULTS;
    });

    return NextResponse.json({ success: true, results, total: results.length, query: q });
  } catch {
    return NextResponse.json({ success: false, message: "Search failed" }, { status: 500 });
  }
});
