
import "server-only";

import type { PoolClient } from "@neondatabase/serverless";
import { postgres } from "@/agent/runtime/postgres";

export type IssueStatus = "open" | "investigating" | "resolved";
export type IssuePriority = "high" | "medium" | "low";

export type IssueHistoryRecord = {
  id: string;
  fingerprint: string;
  apiPath: string;
  title: string;
  status: IssueStatus;
  priority: IssuePriority;
  firstDetectedAt: number;
  lastDetectedAt: number;
  occurrenceCount: number;
  reopenedCount?: number;
  investigationIds: string[];
  latestInvestigationId: string;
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
  recommendation?: {
    title: string;
    recommendation: string;
    reason: string;
    sourceLines: number[];
  } | null;
  updatedAt: number;
};

const MAX_ISSUES = 500;

type IssueRow = {
  id: string;
  record_json: string;
};

type PostgresClient = PoolClient;

function readIssueRow(row: IssueRow): IssueHistoryRecord {
  return JSON.parse(row.record_json) as IssueHistoryRecord;
}

async function getAllIssues(
  client?: PostgresClient,
): Promise<IssueHistoryRecord[]> {
  const result = client
    ? await client.query<IssueRow>(
        "SELECT id, record_json FROM agent_issues",
      )
    : await postgres.query<IssueRow>(
        "SELECT id, record_json FROM agent_issues",
      );

  return result.rows.map(readIssueRow);
}

async function saveIssue(
  client: PostgresClient,
  issue: IssueHistoryRecord,
): Promise<void> {
  await client.query(
    `
    INSERT INTO agent_issues (
      id,
      fingerprint,
      status,
      latest_investigation_id,
      last_detected_at,
      record_json
    )
    VALUES ($1, $2, $3, $4, $5, $6)
    ON CONFLICT (id) DO UPDATE SET
      fingerprint = EXCLUDED.fingerprint,
      status = EXCLUDED.status,
      latest_investigation_id = EXCLUDED.latest_investigation_id,
      last_detected_at = EXCLUDED.last_detected_at,
      record_json = EXCLUDED.record_json
    `,
    [
      issue.id,
      issue.fingerprint,
      issue.status,
      issue.latestInvestigationId,
      issue.lastDetectedAt,
      JSON.stringify(issue),
    ],
  );
}

function createFingerprint(
  apiPath: string,
  bottleneckName?: string | null,
  likelyCause?: string | null,
): string {
  const normalizedPath = apiPath.trim().toLowerCase();

  const normalizedProblem = (
    bottleneckName?.trim() ||
    likelyCause?.trim() ||
    "general-api-health"
  )
    .toLowerCase()
    .replace(/\s+/g, " ");

  return `${normalizedPath}::${normalizedProblem}`;
}

async function findIssueByInvestigationId(
  investigationId: string,
  client?: PostgresClient,
): Promise<IssueHistoryRecord | undefined> {
  const issues = await getAllIssues(client);

  return issues.find(
    (issue) =>
      issue.latestInvestigationId === investigationId ||
      issue.investigationIds.includes(investigationId),
  );
}

export async function getIssues(): Promise<IssueHistoryRecord[]> {
  const issues = await getAllIssues();

  return issues.sort(
    (a, b) => b.lastDetectedAt - a.lastDetectedAt,
  );
}

export async function getIssueById(
  id: string,
): Promise<IssueHistoryRecord | undefined> {
  const result = await postgres.query<IssueRow>(
    `
    SELECT id, record_json
    FROM agent_issues
    WHERE id = $1
    `,
    [id],
  );

  const row = result.rows[0];

  return row ? readIssueRow(row) : undefined;
}

export async function updateIssueStatus(
  id: string,
  status: IssueStatus,
): Promise<IssueHistoryRecord | null> {
  const client = await postgres.connect();

  try {
    await client.query("BEGIN");

    const result = await client.query<IssueRow>(
      `
      SELECT id, record_json
      FROM agent_issues
      WHERE id = $1
      FOR UPDATE
      `,
      [id],
    );

    const row = result.rows[0];

    if (!row) {
      await client.query("COMMIT");
      return null;
    }

    const issue = readIssueRow(row);

    const updated: IssueHistoryRecord = {
      ...issue,
      status,
      updatedAt: Date.now(),
    };

    await saveIssue(client, updated);
    await client.query("COMMIT");

    return updated;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

export async function upsertIssue(input: {
  apiPath: string;
  investigationId: string;
  priority?: IssuePriority;
  bottleneck?: IssueHistoryRecord["bottleneck"];
  rootCause?: IssueHistoryRecord["rootCause"];
  recommendation?: IssueHistoryRecord["recommendation"];
}): Promise<IssueHistoryRecord> {
  const client = await postgres.connect();

  try {
    await client.query("BEGIN");

    const now = Date.now();

    const fingerprint = createFingerprint(
      input.apiPath,
      input.bottleneck?.name,
      input.rootCause?.likelyCause,
    );

    // Serialize concurrent upserts for the same fingerprint.
    await client.query(
      "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
      [fingerprint],
    );

    const result = await client.query<IssueRow>(
      `
      SELECT id, record_json
      FROM agent_issues
      WHERE fingerprint = $1
      ORDER BY last_detected_at DESC, id ASC
      LIMIT 1
      FOR UPDATE
      `,
      [fingerprint],
    );

    const existingRow = result.rows[0];

    if (existingRow) {
      const existing = readIssueRow(existingRow);

      const alreadyLinked = existing.investigationIds.includes(
        input.investigationId,
      );

      const isReopened =
        existing.status === "resolved" && !alreadyLinked;

      const updated: IssueHistoryRecord = {
        ...existing,
        status: alreadyLinked ? existing.status : "open",
        priority: input.priority ?? existing.priority,
        lastDetectedAt: alreadyLinked
          ? existing.lastDetectedAt
          : now,
        occurrenceCount: alreadyLinked
          ? existing.occurrenceCount
          : existing.occurrenceCount + 1,
        reopenedCount:
          (existing.reopenedCount ?? 0) + (isReopened ? 1 : 0),
        investigationIds: alreadyLinked
          ? existing.investigationIds
          : [
              input.investigationId,
              ...existing.investigationIds,
            ].slice(0, MAX_ISSUES),
        latestInvestigationId: alreadyLinked
          ? existing.latestInvestigationId
          : input.investigationId,
        bottleneck: input.bottleneck ?? existing.bottleneck,
        rootCause: input.rootCause ?? existing.rootCause,
        recommendation:
          input.recommendation ?? existing.recommendation,
        updatedAt: now,
      };

      await saveIssue(client, updated);
      await client.query("COMMIT");

      return updated;
    }

    const issue: IssueHistoryRecord = {
      id: crypto.randomUUID(),
      fingerprint,
      apiPath: input.apiPath,
      title: input.bottleneck?.name
        ? `Slow operation: ${input.bottleneck.name}`
        : input.rootCause?.likelyCause ||
          `API issue: ${input.apiPath}`,
      status: "open",
      priority: input.priority ?? "medium",
      firstDetectedAt: now,
      lastDetectedAt: now,
      occurrenceCount: 1,
      reopenedCount: 0,
      investigationIds: [input.investigationId],
      latestInvestigationId: input.investigationId,
      bottleneck: input.bottleneck ?? null,
      rootCause: input.rootCause ?? null,
      recommendation: input.recommendation ?? null,
      updatedAt: now,
    };

    await saveIssue(client, issue);

    // Retain the newest 500 issues.
    await client.query(
      `
      DELETE FROM agent_issues
      WHERE id IN (
        SELECT id
        FROM agent_issues
        ORDER BY last_detected_at DESC, id ASC
        OFFSET $1
      )
      `,
      [MAX_ISSUES],
    );

    await client.query("COMMIT");

    return issue;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

export async function resolveIssue(
  id: string,
): Promise<IssueHistoryRecord | null> {
  return updateIssueStatus(id, "resolved");
}

export async function getIssueByInvestigationId(
  investigationId: string,
): Promise<IssueHistoryRecord | undefined> {
  return findIssueByInvestigationId(investigationId);
}

export async function resolveIssueForInvestigation(
  id: string,
  investigationId: string,
): Promise<IssueHistoryRecord | null> {
  const client = await postgres.connect();

  try {
    await client.query("BEGIN");

    const result = await client.query<IssueRow>(
      `
      SELECT id, record_json
      FROM agent_issues
      WHERE id = $1
      FOR UPDATE
      `,
      [id],
    );

    const row = result.rows[0];

    if (!row) {
      await client.query("COMMIT");
      return null;
    }

    const issue = readIssueRow(row);

    if (
      issue.status !== "investigating" ||
      issue.latestInvestigationId !== investigationId
    ) {
      console.warn("GUARDED ISSUE RESOLUTION SKIPPED:", {
        issueId: id,
        requestedInvestigationId: investigationId,
        latestInvestigationId: issue.latestInvestigationId,
        status: issue.status,
      });

      await client.query("COMMIT");
      return null;
    }

    const updated: IssueHistoryRecord = {
      ...issue,
      status: "resolved",
      updatedAt: Date.now(),
    };

    await saveIssue(client, updated);
    await client.query("COMMIT");

    return updated;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

export async function updateIssueStatusForInvestigation(
  investigationId: string,
  status: IssueStatus,
): Promise<IssueHistoryRecord | null> {
  const client = await postgres.connect();

  try {
    await client.query("BEGIN");

    const found = await findIssueByInvestigationId(
      investigationId,
      client,
    );

    if (!found) {
      console.warn("ISSUE NOT FOUND FOR INVESTIGATION:", {
        investigationId,
        status,
      });

      await client.query("COMMIT");
      return null;
    }

    // Lock and re-read the issue before applying the transition.
    const result = await client.query<IssueRow>(
      `
      SELECT id, record_json
      FROM agent_issues
      WHERE id = $1
      FOR UPDATE
      `,
      [found.id],
    );

    const row = result.rows[0];

    if (!row) {
      await client.query("COMMIT");
      return null;
    }

    const issue = readIssueRow(row);

    if (issue.latestInvestigationId !== investigationId) {
      console.warn("STALE INVESTIGATION STATUS UPDATE SKIPPED:", {
        issueId: issue.id,
        requestedInvestigationId: investigationId,
        latestInvestigationId: issue.latestInvestigationId,
        requestedStatus: status,
      });

      await client.query("COMMIT");
      return null;
    }

    // Preserve the existing investigation lifecycle guards.
    if (
      (status === "investigating" && issue.status === "resolved") ||
      (status === "open" && issue.status !== "investigating") ||
      status === "resolved"
    ) {
      console.warn("INVALID INVESTIGATION STATUS TRANSITION SKIPPED:", {
        issueId: issue.id,
        investigationId,
        currentStatus: issue.status,
        requestedStatus: status,
      });

      await client.query("COMMIT");
      return null;
    }

    const updated: IssueHistoryRecord = {
      ...issue,
      status,
      updatedAt: Date.now(),
    };

    await saveIssue(client, updated);
    await client.query("COMMIT");

    return updated;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

export async function clearIssues(): Promise<void> {
  await postgres.query("DELETE FROM agent_issues");
}
