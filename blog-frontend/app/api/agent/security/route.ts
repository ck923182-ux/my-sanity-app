import { NextResponse } from "next/server";
import { getSecurityAlerts } from "@/agent/security-store";
import { getErrorFingerprints } from "@/agent/store";
import { authorizeAdminApi } from "@/auth/guards";

export const dynamic = "force-dynamic";

export async function GET() {
  const authError = await authorizeAdminApi();
  if (authError) return authError;

  try {
    const [alerts, errorFingerprints] = await Promise.all([
      getSecurityAlerts(),
      getErrorFingerprints(),
    ]);

    return NextResponse.json({
      success: true,
      alerts,
      errorFingerprints,
      summary: {
        openAlerts: alerts.filter((a) => !a.resolvedAt).length,
        uniqueErrors: errorFingerprints.length,
        totalCrashes: errorFingerprints.reduce((s, f) => s + f.occurrences, 0),
      },
    });
  } catch (e) {
    return NextResponse.json({ success: false, message: e instanceof Error ? e.message : "Failed" }, { status: 500 });
  }
}
