import { NextResponse } from "next/server";

import { clearRequestLogs } from "@/agent/store";
import { clearInvestigations } from "@/agent/investigation-store";
import { clearIssues } from "@/agent/issue-store";
import { clearAiStore } from "@/agent/ai-store";
import { authorizeAdminApi } from "@/auth/guards";
import { postgres } from "@/agent/runtime/postgres";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(_request: Request): Promise<NextResponse> {
  const authError = await authorizeAdminApi();
  if (authError) return authError;

  try {
    // 1. Clear in-memory AI diagnosis cache (synchronous, no DB).
    clearAiStore();

    // 2. Clear all Postgres agent tables in a single transaction so the
    //    result is atomic — the dashboard never sees a half-cleared state.
    const client = await postgres.connect();

    try {
      await client.query("BEGIN");

      await client.query("DELETE FROM api_request_logs");
      await client.query("DELETE FROM api_request_reservations");
      await client.query("DELETE FROM agent_investigations");
      await client.query("DELETE FROM agent_issues");
      await client.query("DELETE FROM agent_rate_limits");

      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    } finally {
      client.release();
    }

    console.log("AGENT RESET: All agent data cleared.");

    return NextResponse.json({
      success: true,
      message: "All agent data cleared. Ready for a fresh demo.",
      cleared: [
        "api_request_logs",
        "api_request_reservations",
        "agent_investigations",
        "agent_issues",
        "agent_rate_limits",
        "ai_store (in-memory)",
      ],
    });
  } catch (error) {
    console.error("AGENT RESET FAILED:", {
      errorName:
        error instanceof Error ? error.name.slice(0, 100) : "UnknownError",
    });

    return NextResponse.json(
      {
        success: false,
        message: "Failed to reset agent data.",
      },
      { status: 500 },
    );
  }
}
