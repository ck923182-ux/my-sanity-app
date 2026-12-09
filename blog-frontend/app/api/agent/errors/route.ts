import { NextResponse } from "next/server";
import { getErrorFingerprints } from "@/agent/store";
import { authorizeAdminApi } from "@/auth/guards";

export const dynamic = "force-dynamic";

export async function GET() {
  const authError = await authorizeAdminApi();
  if (authError) return authError;

  try {
    const fingerprints = await getErrorFingerprints();
    return NextResponse.json({ success: true, fingerprints, total: fingerprints.length });
  } catch (e) {
    return NextResponse.json({ success: false, message: e instanceof Error ? e.message : "Failed" }, { status: 500 });
  }
}
