import "server-only";
import { postgres } from "@/agent/runtime/postgres";

export type AuditAction =
  | "login"
  | "logout"
  | "investigation.start"
  | "investigation.complete"
  | "issue.status_change"
  | "data.reset"
  | "security.secret_detected"
  | "notification.sent";

export type AuditLog = {
  id: string;
  action: AuditAction;
  actorId: string;      // user ID or "system"
  actorEmail: string;
  targetType?: string;  // "investigation", "issue", "endpoint"
  targetId?: string;
  detail: string;       // human-readable description
  ip?: string;
  timestamp: number;
};

type AuditRow = {
  id: string;
  action: string;
  actor_id: string;
  actor_email: string;
  target_type: string | null;
  target_id: string | null;
  detail: string;
  ip: string | null;
  timestamp: string;
};

function fromRow(r: AuditRow): AuditLog {
  return {
    id: r.id,
    action: r.action as AuditAction,
    actorId: r.actor_id,
    actorEmail: r.actor_email,
    targetType: r.target_type ?? undefined,
    targetId: r.target_id ?? undefined,
    detail: r.detail,
    ip: r.ip ?? undefined,
    timestamp: Number(r.timestamp),
  };
}

export async function addAuditLog(entry: Omit<AuditLog, "id">): Promise<void> {
  try {
    await postgres.query(
      `INSERT INTO agent_audit_logs
         (id, action, actor_id, actor_email, target_type, target_id, detail, ip, timestamp)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [
        crypto.randomUUID(),
        entry.action,
        entry.actorId,
        entry.actorEmail,
        entry.targetType ?? null,
        entry.targetId ?? null,
        entry.detail,
        entry.ip ?? null,
        entry.timestamp,
      ],
    );
  } catch {
    // Audit log failure must never crash the caller
  }
}

export async function getAuditLogs(limit = 200): Promise<AuditLog[]> {
  const result = await postgres.query<AuditRow>(
    `SELECT * FROM agent_audit_logs ORDER BY timestamp DESC LIMIT $1`,
    [limit],
  );
  return result.rows.map(fromRow);
}
