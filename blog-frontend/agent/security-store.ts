import "server-only";
import { postgres } from "@/agent/runtime/postgres";
import type { SecurityFinding } from "@/agent/source-analysis-service";

export type SecurityAlert = {
  id: string;
  apiPath: string;
  investigationId: string;
  findings: SecurityFinding[];
  resolvedAt?: number;
  createdAt: number;
};

type AlertRow = {
  id: string;
  api_path: string;
  investigation_id: string;
  findings_json: string;
  resolved_at: string | null;
  created_at: string;
};

export async function upsertSecurityAlert(
  apiPath: string,
  investigationId: string,
  findings: SecurityFinding[],
): Promise<void> {
  if (findings.length === 0) return;

  try {
    await postgres.query(
      `INSERT INTO agent_security_alerts
         (id, api_path, investigation_id, findings_json, created_at)
       VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (api_path) DO UPDATE SET
         investigation_id = EXCLUDED.investigation_id,
         findings_json    = EXCLUDED.findings_json,
         created_at       = EXCLUDED.created_at,
         resolved_at      = NULL`,
      [
        crypto.randomUUID(),
        apiPath,
        investigationId,
        JSON.stringify(findings),
        Date.now(),
      ],
    );
  } catch {
    // Never crash caller
  }
}

export async function getSecurityAlerts(): Promise<SecurityAlert[]> {
  try {
    const result = await postgres.query<AlertRow>(
      `SELECT * FROM agent_security_alerts ORDER BY created_at DESC`,
    );
    return result.rows.map((r) => ({
      id: r.id,
      apiPath: r.api_path,
      investigationId: r.investigation_id,
      findings: JSON.parse(r.findings_json) as SecurityFinding[],
      resolvedAt: r.resolved_at ? Number(r.resolved_at) : undefined,
      createdAt: Number(r.created_at),
    }));
  } catch {
    return [];
  }
}

// Secret redaction — scrub known key patterns from strings before storing
const REDACT_PATTERNS: RegExp[] = [
  /sk_live_[A-Za-z0-9]{20,}/g,
  /sk_test_[A-Za-z0-9]{20,}/g,
  /pk_live_[A-Za-z0-9]{20,}/g,
  /whsec_[A-Za-z0-9]{20,}/g,
  /stripe_secret_[A-Za-z0-9_]{10,}/g,
  /webhook_secret_[A-Za-z0-9_]{10,}/g,
  /billing_api_key_[A-Za-z0-9_]{10,}/g,
  /(password|secret|token|key)\s*[:=]\s*["']([^"']{8,})["']/gi,
];

export function redactSecrets(text: string): string {
  if (!text) return text;
  let result = text;
  for (const pattern of REDACT_PATTERNS) {
    result = result.replace(pattern, "[REDACTED]");
  }
  return result;
}
