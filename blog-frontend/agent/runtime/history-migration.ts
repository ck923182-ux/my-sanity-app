
import fs from "node:fs";
import path from "node:path";
import { postgres } from "@/agent/runtime/postgres";

const ISSUES_FILE = path.resolve(
  process.cwd(),
  "agent",
  "data",
  "issues.json",
);

const INVESTIGATIONS_FILE = path.resolve(
  process.cwd(),
  "agent",
  "data",
  "investigations.json",
);

const MIGRATION_ID = "json-history-to-sqlite-v1";

type JsonRecord = Record<string, unknown>;

function readJsonArray(filePath: string): JsonRecord[] {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Migration source file is missing: ${filePath}`);
  }

  const content = fs.readFileSync(filePath, "utf8");

  let parsed: unknown;

  try {
    parsed = JSON.parse(content);
  } catch {
    throw new Error(`Invalid JSON in migration source: ${filePath}`);
  }

  if (!Array.isArray(parsed)) {
    throw new Error(`Expected a JSON array in: ${filePath}`);
  }

  return parsed.map((record, index) => {
    if (
      record === null ||
      typeof record !== "object" ||
      Array.isArray(record)
    ) {
      throw new Error(
        `Invalid record at index ${index} in ${filePath}`,
      );
    }

    return record as JsonRecord;
  });
}

function requiredString(
  record: JsonRecord,
  field: string,
  source: string,
): string {
  const value = record[field];

  if (typeof value !== "string" || value.length === 0) {
    throw new Error(
      `Invalid "${field}" in ${source} migration record`,
    );
  }

  return value;
}

function requiredNumber(
  record: JsonRecord,
  field: string,
  source: string,
): number {
  const value = record[field];

  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error(
      `Invalid "${field}" in ${source} migration record`,
    );
  }

  return value;
}

export async function migrateLegacyHistory(): Promise<void> {
  const client = await postgres.connect();

  try {
    await client.query("BEGIN");

    const completed = await client.query(
      `SELECT migration_id
       FROM agent_history_migrations
       WHERE migration_id = $1`,
      [MIGRATION_ID],
    );

    if (completed.rowCount && completed.rowCount > 0) {
      await client.query("COMMIT");
      return;
    }

    // Read and validate both sources before inserting any records.
    const issues = readJsonArray(ISSUES_FILE);
    const investigations = readJsonArray(INVESTIGATIONS_FILE);

    for (const issue of issues) {
      const id = requiredString(issue, "id", "issue");
      const fingerprint = requiredString(
        issue,
        "fingerprint",
        "issue",
      );
      const status = requiredString(issue, "status", "issue");
      const latestInvestigationId = requiredString(
        issue,
        "latestInvestigationId",
        "issue",
      );
      const lastDetectedAt = requiredNumber(
        issue,
        "lastDetectedAt",
        "issue",
      );

      await client.query(
        `INSERT INTO agent_issues (
          id,
          fingerprint,
          status,
          latest_investigation_id,
          last_detected_at,
          record_json
        ) VALUES ($1, $2, $3, $4, $5, $6)
        ON CONFLICT (id) DO NOTHING`,
        [
          id,
          fingerprint,
          status,
          latestInvestigationId,
          lastDetectedAt,
          JSON.stringify(issue),
        ],
      );
    }

    for (const investigation of investigations) {
      const id = requiredString(
        investigation,
        "id",
        "investigation",
      );
      const apiPath = requiredString(
        investigation,
        "apiPath",
        "investigation",
      );
      const status = requiredString(
        investigation,
        "status",
        "investigation",
      );
      const createdAt = requiredNumber(
        investigation,
        "createdAt",
        "investigation",
      );

      const taskId = investigation.taskId;

      if (taskId !== undefined && typeof taskId !== "string") {
        throw new Error(
          `Invalid "taskId" in investigation ${id}`,
        );
      }

      await client.query(
        `INSERT INTO agent_investigations (
          id,
          task_id,
          api_path,
          status,
          created_at,
          record_json
        ) VALUES ($1, $2, $3, $4, $5, $6)
        ON CONFLICT (id) DO NOTHING`,
        [
          id,
          taskId ?? null,
          apiPath,
          status,
          createdAt,
          JSON.stringify(investigation),
        ],
      );
    }

    await client.query(
      `INSERT INTO agent_history_migrations (
        migration_id,
        completed_at
      ) VALUES ($1, $2)
      ON CONFLICT (migration_id) DO NOTHING`,
      [MIGRATION_ID, Date.now()],
    );

    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}
