/**
 * Demo API: Search Service
 * Public — no auth required. Monitored by the AI agent.
 */

import { NextResponse } from "next/server";
import { withApiMonitoring } from "@/agent/runtime/api-monitor";
import type { OperationRecorder } from "@/agent/runtime/api-monitor";

const RESULTS = [
  { id: "1", title: "Next.js Performance Guide",   score: 0.98, type: "post" },
  { id: "2", title: "TypeScript Best Practices",   score: 0.91, type: "post" },
  { id: "3", title: "React Server Components",     score: 0.87, type: "post" },
];

async function handleSearch(request: Request, operations: OperationRecorder | undefined): Promise<NextResponse> {
  const url      = new URL(request.url);
  const scenario = url.searchParams.get("scenario") ?? "normal";
  const q        = url.searchParams.get("q") ?? "nextjs";

  if (scenario === "slow") {
    const results = await operations!.measure("search.index.query", async () => {
      await new Promise((r) => setTimeout(r, 2800));
      return RESULTS;
    });
    const ranked = await operations!.measure("search.ranking", async () => {
      await new Promise((r) => setTimeout(r, 600));
      return results;
    });
    await operations!.measure("search.facets.aggregate", async () => { await new Promise((r) => setTimeout(r, 400)); });
    return NextResponse.json({ success: true, results: ranked, total: ranked.length, query: q });
  }

  if (scenario === "failure") {
    await operations!.measure("search.index.query", async () => { await new Promise((r) => setTimeout(r, 120)); });
    return NextResponse.json(
      { success: false, message: "Search index is currently rebuilding. Try again in 30 seconds." },
      { status: 503 },
    );
  }

  const results = await operations!.measure("search.index.query", async () => {
    await new Promise((r) => setTimeout(r, 85));
    return RESULTS;
  });
  return NextResponse.json({ success: true, results, total: results.length, query: q });
}

export const GET  = withApiMonitoring(async (req, _ctx, ops) => handleSearch(req, ops));
export const POST = withApiMonitoring(async (req, _ctx, ops) => handleSearch(req, ops));
