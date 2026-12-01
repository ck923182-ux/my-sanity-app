/**
 * Demo API: Newsletter Subscription Service
 *
 * Simulates a newsletter signup flow — email validation,
 * duplicate check, third-party ESP (email service provider) call,
 * and confirmation email dispatch. ESP timeouts are a classic
 * production incident source.
 *
 * Monitored by the AI agent via withApiMonitoring.
 */

import { NextResponse } from "next/server";
import { withApiMonitoring } from "@/agent/runtime/api-monitor";
import { authorizeAdminApi } from "@/auth/guards";

async function simulateEmailValidation(ms: number) {
  await new Promise((r) => setTimeout(r, ms));
}

async function simulateDuplicateCheck(ms: number) {
  await new Promise((r) => setTimeout(r, ms));
}

async function simulateEspApiCall(ms: number) {
  await new Promise((r) => setTimeout(r, ms));
}

async function simulateConfirmationEmail(ms: number) {
  await new Promise((r) => setTimeout(r, ms));
}

export const GET = withApiMonitoring(async (request, _ctx, operations) => {
  return handleNewsletter(request, operations);
});

export const POST = withApiMonitoring(async (request, _ctx, operations) => {
  return handleNewsletter(request, operations);
});

async function handleNewsletter(request: Request, operations: import("@/agent/runtime/api-monitor").OperationRecorder | undefined): Promise<import("next/server").NextResponse> {
  const authError = await authorizeAdminApi();
  if (authError) return authError;

  const url = new URL(request.url);
  const scenario = url.searchParams.get("scenario") ?? "normal";

  try {
    let body: { email?: string } = {};
    try {
      body = await request.clone().json() as { email?: string };
    } catch { /* use defaults */ }

    const email = body.email ?? "demo@example.com";

    if (scenario === "slow") {
      await operations!.measure("email.validate", async () => {
        await simulateEmailValidation(200);
      });

      await operations!.measure("db.subscriber.duplicateCheck", async () => {
        await simulateDuplicateCheck(180);
      });

      // ESP API is slow — no timeout configured
      await operations!.measure("esp.api.subscribe", async () => {
        await simulateEspApiCall(3200);
      });

      await operations!.measure("email.confirmation.send", async () => {
        await simulateConfirmationEmail(400);
      });

      return NextResponse.json({ success: true, message: "Subscribed successfully.", email });
    }

    if (scenario === "failure") {
      await operations!.measure("email.validate", async () => {
        await simulateEmailValidation(50);
      });

      await operations!.measure("esp.api.subscribe", async () => {
        await simulateEspApiCall(900);
      });

      return NextResponse.json(
        { success: false, message: "Email service provider returned 500. Subscription not saved." },
        { status: 502 },
      );
    }

    // Normal
    await operations!.measure("email.validate", async () => {
      await simulateEmailValidation(30);
    });

    await operations!.measure("db.subscriber.duplicateCheck", async () => {
      await simulateDuplicateCheck(25);
    });

    await operations!.measure("esp.api.subscribe", async () => {
      await simulateEspApiCall(180);
    });

    return NextResponse.json({ success: true, message: "Subscribed successfully.", email });
  } catch {
    return NextResponse.json({ success: false, message: "Internal server error" }, { status: 500 });
  }
}
