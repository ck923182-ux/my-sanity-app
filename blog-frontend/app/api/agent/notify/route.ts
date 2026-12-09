import { NextResponse } from "next/server";
import { sendNotification } from "@/agent/notification-service";
import { authorizeAdminApi } from "@/auth/guards";

export const dynamic = "force-dynamic";

// Manual test: POST /api/agent/notify
// Body: { "event": "critical_issue", "apiPath": "/api/demo/products", "title": "...", "detail": "..." }
export async function POST(request: Request) {
  const authError = await authorizeAdminApi();
  if (authError) return authError;

  try {
    const body = await request.json() as {
      event: "critical_issue" | "server_crash" | "security_alert" | "investigation_complete";
      apiPath: string;
      title: string;
      detail: string;
    };

    const result = await sendNotification({ ...body });

    return NextResponse.json({ success: true, ...result });
  } catch (e) {
    return NextResponse.json({ success: false, message: e instanceof Error ? e.message : "Failed" }, { status: 500 });
  }
}
