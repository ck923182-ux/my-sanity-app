import { NextResponse } from "next/server";

// Temporary debug endpoint — REMOVE BEFORE REAL PRODUCTION USE
// Shows which env vars are present (not their values) so we can
// diagnose why the server is crashing on Vercel.
export const dynamic = "force-dynamic";

export async function GET() {
  const required = [
    "DATABASE_URL",
    "BETTER_AUTH_SECRET",
    "BETTER_AUTH_URL",
    "MANUS_API_KEY",
    "MANUS_PROJECT_ID",
    "SANITY_WRITE_TOKEN",
    "ADMIN_API_SECRET",
    "SANITY_WEBHOOK_SECRET",
    "NEXT_PUBLIC_SANITY_PROJECT_ID",
    "NEXT_PUBLIC_SANITY_DATASET",
    "NEXT_PUBLIC_SANITY_API_VERSION",
    "NEXT_PUBLIC_SITE_URL",
    "NEXT_PUBLIC_BETTER_AUTH_URL",
  ];

  const status: Record<string, string> = {};

  for (const key of required) {
    const val = process.env[key];
    if (!val) {
      status[key] = "MISSING";
    } else if (key.includes("SECRET") || key.includes("TOKEN") || key.includes("KEY") || key === "DATABASE_URL") {
      status[key] = `SET (${val.length} chars)`;
    } else {
      status[key] = val;
    }
  }

  // Also try importing auth to see if it throws
  let authStatus = "not tested";
  try {
    const { auth } = await import("@/lib/auth");
    authStatus = auth ? "loaded OK" : "null";
  } catch (e) {
    authStatus = `CRASH: ${e instanceof Error ? e.message : String(e)}`;
  }

  // Try postgres
  let dbStatus = "not tested";
  try {
    const { postgres } = await import("@/agent/runtime/postgres");
    const result = await postgres.query("SELECT 1 as ok");
    dbStatus = result.rows[0]?.ok === 1 ? "connected OK" : "unexpected result";
  } catch (e) {
    dbStatus = `CRASH: ${e instanceof Error ? e.message : String(e)}`;
  }

  return NextResponse.json({
    env: status,
    authStatus,
    dbStatus,
    nodeEnv: process.env.NODE_ENV,
  });
}
