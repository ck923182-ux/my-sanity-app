import { NextResponse } from "next/server";
import { getHourlyTraffic } from "@/agent/store";
import { authorizeAdminApi } from "@/auth/guards";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const authError = await authorizeAdminApi();
  if (authError) return authError;

  try {
    const hours = Number(new URL(request.url).searchParams.get("hours") ?? 24);
    const traffic = await getHourlyTraffic(Math.min(hours, 168));
    return NextResponse.json({ success: true, traffic, hours });
  } catch (e) {
    return NextResponse.json({ success: false, message: e instanceof Error ? e.message : "Failed" }, { status: 500 });
  }
}
