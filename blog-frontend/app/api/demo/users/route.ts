/**
 * Demo API: User Profile Service
 *
 * Simulates user authentication verification, profile fetching,
 * and permission checks — a common pattern in production APIs
 * that becomes slow when session validation hits external services.
 *
 * Monitored by the AI agent via withApiMonitoring.
 */

import { NextResponse } from "next/server";
import { withApiMonitoring } from "@/agent/runtime/api-monitor";
import { authorizeAdminApi } from "@/auth/guards";

async function simulateSessionValidation(ms: number) {
  await new Promise((r) => setTimeout(r, ms));
}

async function simulateDbLookup(ms: number) {
  await new Promise((r) => setTimeout(r, ms));
}

async function simulatePermissionCheck(ms: number) {
  await new Promise((r) => setTimeout(r, ms));
}

export const GET = withApiMonitoring(async (request, _ctx, operations) => {
  const authError = await authorizeAdminApi();
  if (authError) return authError;

  const url = new URL(request.url);
  const scenario = url.searchParams.get("scenario") ?? "normal";

  try {
    if (scenario === "slow") {
      // Session validation calling external auth service — no connection pool
      await operations!.measure("auth.session.validate", async () => {
        await simulateSessionValidation(2200);
      });

      const user = await operations!.measure("db.user.findById", async () => {
        await simulateDbLookup(400);
        return { id: "usr_123", name: "Jane Smith", role: "editor", email: "jane@example.com" };
      });

      await operations!.measure("permissions.check", async () => {
        await simulatePermissionCheck(300);
      });

      return NextResponse.json({ success: true, user });
    }

    if (scenario === "failure") {
      await operations!.measure("auth.session.validate", async () => {
        await simulateSessionValidation(180);
      });

      return NextResponse.json(
        { success: false, message: "Auth service unavailable. JWT signing key rotation in progress." },
        { status: 502 },
      );
    }

    if (scenario === "auth-timeout") {
      await operations!.measure("auth.session.validate", async () => {
        await simulateSessionValidation(5000);
      });

      return NextResponse.json(
        { success: false, message: "Authentication service timed out." },
        { status: 504 },
      );
    }

    // Normal
    await operations!.measure("auth.session.validate", async () => {
      await simulateSessionValidation(45);
    });

    const user = await operations!.measure("db.user.findById", async () => {
      await simulateDbLookup(30);
      return { id: "usr_123", name: "Jane Smith", role: "editor", email: "jane@example.com" };
    });

    return NextResponse.json({ success: true, user });
  } catch {
    return NextResponse.json({ success: false, message: "Internal server error" }, { status: 500 });
  }
});
