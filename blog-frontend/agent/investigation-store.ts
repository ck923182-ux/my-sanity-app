
import "server-only";

import type { SourceAnalysisDiagnosis } from "@/agent/ai/source-analysis-agent";
import { postgres } from "@/agent/runtime/postgres";

export type InvestigationHistoryRecord = {
  id: string;
  apiPath: string;
  createdAt: number;
  status: "processing" | "completed" | "failed";
  taskId?: string;
  sourceAnalysis?: {
    filePath?: string;
    runtime?: { duration: number; status: number } | null;
    bottleneck?: {
      name: string;
      duration: number;
      percentage: number;
    } | null;
    rootCause?: {
      likelyCause: string;
      explanation: string;
      duration: number;
      bottleneckDuration: number;
      sourceLines: number[];
    } | null;
    developerRecommendation?: {
      priority: "high" | "medium" | "low";
      title: string;
      recommendation: string;
      reason: string;
      sourceLines: number[];
    } | null;
    sourceContext?: {
      startLine: number;
      endLine: number;
      code: string;
    } | null;
  };
  ai?: SourceAnalysisDiagnosis | null;
  error?: string;
};

const MAX_INVESTIGATIONS = 100;

type InvestigationRow = {
  id: string;
  record_json: string;
};

function readInvestigationRow(
  row: InvestigationRow,
): InvestigationHistoryRecord {
  return JSON.parse(row.record_json) as InvestigationHistoryRecord;
}

export async function addInvestigation(
  investigation: InvestigationHistoryRecord,
): Promise<InvestigationHistoryRecord> {
  const client = await postgres.connect();

  try {
    await client.query("BEGIN");

    await client.query(
      `
      INSERT INTO agent_investigations (
        id,
        task_id,
        api_path,
        status,
        created_at,
        record_json
      )
      VALUES ($1, $2, $3, $4, $5, $6)
      ON CONFLICT (id) DO UPDATE SET
        task_id = EXCLUDED.task_id,
        api_path = EXCLUDED.api_path,
        status = EXCLUDED.status,
        created_at = EXCLUDED.created_at,
        record_json = EXCLUDED.record_json
      `,
      [
        investigation.id,
        investigation.taskId ?? null,
        investigation.apiPath,
        investigation.status,
        investigation.createdAt,
        JSON.stringify(investigation),
      ],
    );

    await client.query(
      `
      DELETE FROM agent_investigations
      WHERE id IN (
        SELECT id
        FROM agent_investigations
        ORDER BY created_at DESC, id ASC
        OFFSET $1
      )
      `,
      [MAX_INVESTIGATIONS],
    );

    await client.query("COMMIT");

    return investigation;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

export async function getInvestigations(): Promise<
  InvestigationHistoryRecord[]
> {
  const result = await postgres.query<InvestigationRow>(
    `
    SELECT id, record_json
    FROM agent_investigations
    ORDER BY created_at DESC, id ASC
    `,
  );

  return result.rows.map(readInvestigationRow);
}

export async function getInvestigationById(
  id: string,
): Promise<InvestigationHistoryRecord | undefined> {
  const result = await postgres.query<InvestigationRow>(
    `
    SELECT id, record_json
    FROM agent_investigations
    WHERE id = $1
    `,
    [id],
  );

  const row = result.rows[0];

  return row ? readInvestigationRow(row) : undefined;
}

export async function updateInvestigation(
  id: string,
  updates: Partial<InvestigationHistoryRecord>,
): Promise<InvestigationHistoryRecord | null> {
  const client = await postgres.connect();

  try {
    await client.query("BEGIN");

    const result = await client.query<InvestigationRow>(
      `
      SELECT id, record_json
      FROM agent_investigations
      WHERE id = $1
      FOR UPDATE
      `,
      [id],
    );

    const row = result.rows[0];

    if (!row) {
      await client.query("COMMIT");

      console.error("INVESTIGATION NOT FOUND:", {
        investigationId: id,
      });

      return null;
    }

    const current = readInvestigationRow(row);

    const updated: InvestigationHistoryRecord = {
      ...current,
      status: updates.status ?? current.status,
      ai: updates.ai === undefined ? current.ai : updates.ai,
      error: updates.error === undefined ? current.error : updates.error,
      sourceAnalysis:
        updates.sourceAnalysis === undefined
          ? current.sourceAnalysis
          : updates.sourceAnalysis,
    };

    await client.query(
      `
      UPDATE agent_investigations
      SET task_id = $2,
          api_path = $3,
          status = $4,
          created_at = $5,
          record_json = $6
      WHERE id = $1
      `,
      [
        updated.id,
        updated.taskId ?? null,
        updated.apiPath,
        updated.status,
        updated.createdAt,
        JSON.stringify(updated),
      ],
    );

    await client.query("COMMIT");

    return updated;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

export async function clearInvestigations(): Promise<void> {
  await postgres.query("DELETE FROM agent_investigations");
}
