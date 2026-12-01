/**
 * Demo API: Analytics Service
 *
 * Simulates a page-view analytics endpoint — event ingestion,
 * real-time counter updates, and time-series aggregation.
 * Write-heavy APIs like this commonly hit lock contention
 * and unindexed aggregation queries in production.
 *
 * Monitored by the AI agent via withApiMonitoring.
 */

import { NextResponse } from "next/server";
import { withApiMonitoring } from "@/agent/runtime/api-monitor";
import { authorizeAdminApi } from "@/auth/guards";

async function simulateEventIngest(ms: number) {
  await new Promise((r) => setTimeout(r, ms));
}

async function simulateCounterUpdate(ms: number) {
  await new Promise((r) => setTimeout(r, ms));
}

async function simulateTimeSeriesAggregation(ms: number) {
  await new Promise((r) => setTimeout(r, ms));
}

export const GET = withApiMonitoring(async (request, _ctx, operations) => {
  return handleAnalytics(request, operations);
});

export const POST = withApiMonitoring(async (request, _ctx, operations) => {
  return handleAnalytics(request, operations);
});

async function handleAnalytics(request: Request, operations: import("@/agent/runtime/api-monitor").OperationRecorder | undefined): Promise<import("next/server").NextResponse> {
  const authError = await authorizeAdminApi();
  if (authError) return authError;

  const url = new URL(request.url);
  const scenario = url.searchParams.get("scenario") ?? "normal";

  try {
    let body: { page?: string; event?: string } = {};
    try {
      body = await request.clone().json() as { page?: string; event?: string };
    } catch {
      body = { page: "/blog/getting-started", event: "page_view" };
    }

    if (scenario === "slow") {
      await operations!.measure("analytics.event.ingest", async () => {
        await simulateEventIngest(300);
      });

      // Lock contention on the counters table — no row-level locking
      await operations!.measure("db.counter.increment", async () => {
        await simulateCounterUpdate(1600);
      });

      // Full table scan for time-series — missing composite index
      await operations!.measure("db.timeseries.aggregate", async () => {
        await simulateTimeSeriesAggregation(1900);
      });

      return NextResponse.json({
        success: true,
        event: body.event ?? "page_view",
        page: body.page,
        recorded: true,
      });
    }

    if (scenario === "failure") {
      await operations!.measure("analytics.event.ingest", async () => {
        await simulateEventIngest(100);
      });

      await operations!.measure("db.counter.increment", async () => {
        await simulateCounterUpdate(200);
      });

      return NextResponse.json(
        { success: false, message: "Analytics write failed. Database write replica is behind by 45s." },
        { status: 500 },
      );
    }

    // Normal
    await operations!.measure("analytics.event.ingest", async () => {
      await simulateEventIngest(40);
    });

    await operations!.measure("db.counter.increment", async () => {
      await simulateCounterUpdate(55);
    });

    return NextResponse.json({
      success: true,
      event: body.event ?? "page_view",
      page: body.page,
      recorded: true,
    });
  } catch {
    return NextResponse.json({ success: false, message: "Analytics ingestion failed" }, { status: 500 });
  }
}
