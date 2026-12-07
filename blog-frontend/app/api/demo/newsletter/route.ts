/**
 * Demo API: Newsletter Subscription Service
 * Public — no auth required. Monitored by the AI agent.
 */

import { NextResponse } from "next/server";
import { withApiMonitoring } from "@/agent/runtime/api-monitor";
import type { OperationRecorder } from "@/agent/runtime/api-monitor";

async function handleNewsletter(request: Request, operations: OperationRecorder | undefined): Promise<NextResponse> {
  const url      = new URL(request.url);
  const scenario = url.searchParams.get("scenario") ?? "normal";

  let body: { email?: string } = {};
  try { body = await request.clone().json() as { email?: string }; } catch { /* use default */ }
  const email = body.email ?? "demo@example.com";

  if (scenario === "slow") {
    await operations!.measure("email.validate",             async () => { await new Promise((r) => setTimeout(r, 200)); });
    await operations!.measure("db.subscriber.duplicateCheck", async () => { await new Promise((r) => setTimeout(r, 180)); });
    await operations!.measure("esp.api.subscribe",          async () => { await new Promise((r) => setTimeout(r, 3200)); });
    await operations!.measure("email.confirmation.send",    async () => { await new Promise((r) => setTimeout(r, 400)); });
    return NextResponse.json({ success: true, message: "Subscribed successfully.", email });
  }

  if (scenario === "failure") {
    await operations!.measure("email.validate",   async () => { await new Promise((r) => setTimeout(r, 50)); });
    await operations!.measure("esp.api.subscribe", async () => { await new Promise((r) => setTimeout(r, 900)); });
    return NextResponse.json(
      { success: false, message: "Email service provider returned 500. Subscription not saved." },
      { status: 502 },
    );
  }

  // normal
  await operations!.measure("email.validate",             async () => { await new Promise((r) => setTimeout(r, 30)); });
  await operations!.measure("db.subscriber.duplicateCheck", async () => { await new Promise((r) => setTimeout(r, 25)); });
  await operations!.measure("esp.api.subscribe",          async () => { await new Promise((r) => setTimeout(r, 180)); });
  return NextResponse.json({ success: true, message: "Subscribed successfully.", email });
}

export const GET  = withApiMonitoring(async (req, _ctx, ops) => handleNewsletter(req, ops));
export const POST = withApiMonitoring(async (req, _ctx, ops) => handleNewsletter(req, ops));
