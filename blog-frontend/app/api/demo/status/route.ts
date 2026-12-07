import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  const results: Record<string, string> = {};

  // 1. Check env vars exist
  results.DATABASE_URL = process.env.DATABASE_URL
    ? `SET (${process.env.DATABASE_URL.length} chars)`
    : "MISSING";

  results.BETTER_AUTH_SECRET = process.env.BETTER_AUTH_SECRET
    ? `SET (${process.env.BETTER_AUTH_SECRET.length} chars)`
    : "MISSING";

  // 2. Try DB connection
  try {
    const { postgres } = await import("@/agent/runtime/postgres");
    const r = await postgres.query("SELECT COUNT(*) as total FROM api_request_logs");
    results.db_connection = "OK";
    results.log_count = String(r.rows[0]?.total ?? 0);
  } catch (e) {
    results.db_connection = `FAIL: ${e instanceof Error ? e.message : String(e)}`;
  }

  // 3. Try inserting a test log
  try {
    const { addRequestLog } = await import("@/agent/store");
    await addRequestLog({
      id: `test-${Date.now()}`,
      method: "GET",
      path: "/api/demo/status-test",
      status: 200,
      duration: 1,
      timestamp: Date.now(),
      isDuplicate: false,
      duplicateCount: 0,
      operations: [],
    });
    results.log_insert = "OK";
  } catch (e) {
    results.log_insert = `FAIL: ${e instanceof Error ? e.message : String(e)}`;
  }

  // 4. Check columns exist
  try {
    const { postgres } = await import("@/agent/runtime/postgres");
    const r = await postgres.query(
      `SELECT column_name FROM information_schema.columns WHERE table_name='api_request_logs' ORDER BY ordinal_position`
    );
    results.columns = r.rows.map((row: { column_name: string }) => row.column_name).join(", ");
  } catch (e) {
    results.columns = `FAIL: ${e instanceof Error ? e.message : String(e)}`;
  }

  return NextResponse.json(results);
}
