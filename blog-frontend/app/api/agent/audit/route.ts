import { NextResponse } from "next/server";
import { getAuditLogs } from "@/agent/audit-store";
import { authorizeAdminApi } from "@/auth/guards";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const authError = await authorizeAdminApi();
  if (authError) return authError;

  try {
    const limit = Number(new URL(request.url).searchParams.get("limit") ?? 200);
    const logs = await getAuditLogs(Math.min(limit, 500));
    return NextResponse.json({ success: true, logs, total: logs.length });
  } catch (e) {
    return NextResponse.json({ success: false, message: e instanceof Error ? e.message : "Failed" }, { status: 500 });
  }
}
