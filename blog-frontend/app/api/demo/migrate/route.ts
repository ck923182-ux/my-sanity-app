import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

// One-time migration — adds caller-info + server-error columns.
// Hit this URL once after deploy, then it can be deleted.
export async function GET() {
  try {
    const { postgres } = await import("@/agent/runtime/postgres");

    await postgres.query(`
      ALTER TABLE api_request_logs
        ADD COLUMN IF NOT EXISTS ip            TEXT,
        ADD COLUMN IF NOT EXISTS country       TEXT,
        ADD COLUMN IF NOT EXISTS platform      TEXT,
        ADD COLUMN IF NOT EXISTS device        TEXT,
        ADD COLUMN IF NOT EXISTS browser       TEXT,
        ADD COLUMN IF NOT EXISTS error_type    TEXT,
        ADD COLUMN IF NOT EXISTS error_message TEXT;
    `);

    const r = await postgres.query(
      `SELECT column_name FROM information_schema.columns
       WHERE table_name = 'api_request_logs' ORDER BY ordinal_position`
    );
    const columns = r.rows.map((row: { column_name: string }) => row.column_name);

    return NextResponse.json({ success: true, message: "Migration complete.", columns });
  } catch (e) {
    return NextResponse.json(
      { success: false, error: e instanceof Error ? e.message : String(e) },
      { status: 500 }
    );
  }
}
