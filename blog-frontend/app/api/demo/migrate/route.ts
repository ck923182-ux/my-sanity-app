import { NextResponse } from "next/server";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { postgres } = await import("@/agent/runtime/postgres");

    // Phase 1 — caller-info columns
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

    // Phase 2 — security alerts table
    await postgres.query(`
      CREATE TABLE IF NOT EXISTS agent_security_alerts (
        id               TEXT PRIMARY KEY,
        api_path         TEXT NOT NULL UNIQUE,
        investigation_id TEXT NOT NULL,
        findings_json    TEXT NOT NULL,
        resolved_at      BIGINT,
        created_at       BIGINT NOT NULL
      );
    `);

    // Phase 3 — audit logs table
    await postgres.query(`
      CREATE TABLE IF NOT EXISTS agent_audit_logs (
        id           TEXT PRIMARY KEY,
        action       TEXT NOT NULL,
        actor_id     TEXT NOT NULL,
        actor_email  TEXT NOT NULL,
        target_type  TEXT,
        target_id    TEXT,
        detail       TEXT NOT NULL,
        ip           TEXT,
        timestamp    BIGINT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_audit_timestamp ON agent_audit_logs(timestamp DESC);
    `);

    const r = await postgres.query(
      `SELECT column_name FROM information_schema.columns
       WHERE table_name = 'api_request_logs' ORDER BY ordinal_position`
    );
    const cols = r.rows.map((row: { column_name: string }) => row.column_name);

    const tables = await postgres.query(
      `SELECT table_name FROM information_schema.tables WHERE table_schema='public' ORDER BY table_name`
    );

    return NextResponse.json({
      success: true,
      message: "All migrations complete.",
      tables: tables.rows.map((t: { table_name: string }) => t.table_name),
      log_columns: cols,
    });
  } catch (e) {
    return NextResponse.json({ success: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
