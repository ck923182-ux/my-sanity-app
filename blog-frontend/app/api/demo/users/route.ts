/**
 * Demo API: User Profile Service
 * Public — no auth required. Monitored by the AI agent.
 */

import { NextResponse } from "next/server";
import { withApiMonitoring } from "@/agent/runtime/api-monitor";
import type { OperationRecorder } from "@/agent/runtime/api-monitor";

async function handleUsers(request: Request, operations: OperationRecorder | undefined): Promise<NextResponse> {
  const scenario = new URL(request.url).searchParams.get("scenario") ?? "normal";

  if (scenario === "slow") {
    await operations!.measure("auth.session.validate", async () => { await new Promise((r) => setTimeout(r, 2200)); });
    const user = await operations!.measure("db.user.findById", async () => {
      await new Promise((r) => setTimeout(r, 400));
      return { id: "usr_123", name: "Jane Smith", role: "editor", email: "jane@example.com" };
    });
    await operations!.measure("permissions.check", async () => { await new Promise((r) => setTimeout(r, 300)); });
    return NextResponse.json({ success: true, user });
  }

  if (scenario === "failure") {
    await operations!.measure("auth.session.validate", async () => { await new Promise((r) => setTimeout(r, 180)); });
    return NextResponse.json(
      { success: false, message: "Auth service unavailable. JWT signing key rotation in progress." },
      { status: 502 },
    );
  }

  if (scenario === "auth-timeout") {
    await operations!.measure("auth.session.validate", async () => { await new Promise((r) => setTimeout(r, 5000)); });
    return NextResponse.json({ success: false, message: "Authentication service timed out." }, { status: 504 });
  }

  // normal
  await operations!.measure("auth.session.validate", async () => { await new Promise((r) => setTimeout(r, 45)); });
  const user = await operations!.measure("db.user.findById", async () => {
    await new Promise((r) => setTimeout(r, 30));
    return { id: "usr_123", name: "Jane Smith", role: "editor", email: "jane@example.com" };
  });
  return NextResponse.json({ success: true, user });
}

export const GET  = withApiMonitoring(async (req, _ctx, ops) => handleUsers(req, ops));
export const POST = withApiMonitoring(async (req, _ctx, ops) => handleUsers(req, ops));
