import { NextResponse } from "next/server";
import { getEndpointDetail } from "@/agent/store";
import { authorizeAdminApi } from "@/auth/guards";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const authError = await authorizeAdminApi();
  if (authError) return authError;

  const url = new URL(request.url);
  const path   = url.searchParams.get("path");
  const method = url.searchParams.get("method") ?? "GET";

  if (!path) {
    return NextResponse.json({ success: false, message: "path is required" }, { status: 400 });
  }

  try {
    const detail = await getEndpointDetail(path, method);
    if (!detail) {
      return NextResponse.json({ success: false, message: "No data for this endpoint" }, { status: 404 });
    }
    return NextResponse.json({ success: true, detail });
  } catch (e) {
    return NextResponse.json({ success: false, message: e instanceof Error ? e.message : "Failed" }, { status: 500 });
  }
}
