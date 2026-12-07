/**
 * Demo API: Analytics Service
 * Public — no auth required. Monitored by the AI agent.
 */

import { NextResponse } from "next/server";
import { withApiMonitoring } from "@/agent/runtime/api-monitor";
import type { OperationRecorder } from "@/agent/runtime/api-monitor";

async function handleAnalytics(request: Request, operations: OperationRecorder | undefined): Promise<NextResponse> {
  const url      = new URL(request.url);
  const scenario = url.searchParams.get("scenario") ?? "normal";

  let body: { page?: string; event?: string } = {};
  try { body = await request.clone().json() as { page?: string; event?: string }; } catch { /* use default */ }

  if (scenario === "slow") {
    await operations!.measure("analytics.event.ingest",    async () => { await new Promise((r) => setTimeout(r, 300)); });
    await operations!.measure("db.counter.increment",      async () => { await new Promise((r) => setTimeout(r, 1600)); });
    await operations!.measure("db.timeseries.aggregate",   async () => { await new Promise((r) => setTimeout(r, 1900)); });
    return NextResponse.json({ success: true, event: body.event ?? "page_view", page: body.page, recorded: true });
  }

  if (scenario === "failure") {
    await operations!.measure("analytics.event.ingest",    async () => { await new Promise((r) => setTimeout(r, 100)); });
    await operations!.measure("db.counter.increment",      async () => { await new Promise((r) => setTimeout(r, 200)); });
    return NextResponse.json(
      { success: false, message: "Analytics write failed. Database write replica is behind by 45s." },
      { status: 500 },
    );
  }

  // normal
  await operations!.measure("analytics.event.ingest",    async () => { await new Promise((r) => setTimeout(r, 40)); });
  await operations!.measure("db.counter.increment",      async () => { await new Promise((r) => setTimeout(r, 55)); });
  return NextResponse.json({ success: true, event: body.event ?? "page_view", page: body.page, recorded: true });
}

export const GET  = withApiMonitoring(async (req, _ctx, ops) => handleAnalytics(req, ops));
export const POST = withApiMonitoring(async (req, _ctx, ops) => handleAnalytics(req, ops));
