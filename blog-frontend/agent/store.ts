
import "server-only";

import type { ApiRequestLog } from "./types";
import { postgres } from "./runtime/postgres";

const MAX_LOGS = 5000;
const DUPLICATE_WINDOW_MS = 5000;

type StoredLog = {
  id: string;
  method: string;
  path: string;
  status: number;
  duration: number | string;
  timestamp: number | string;
  user_agent: string | null;
  request_fingerprint: string | null;
  is_duplicate: boolean;
  duplicate_of: string | null;
  duplicate_count: number;
  operations_json: string;
  ip: string | null;
  country: string | null;
  platform: string | null;
  device: string | null;
  browser: string | null;
  error_type: string | null;
  error_message: string | null;
};

export type DuplicateReservation = {
  isDuplicate: boolean;
  duplicateOf?: string;
  duplicateCount: number;
};

function toStoredLog(log: ApiRequestLog) {
  return {
    id: log.id,
    method: log.method,
    path: log.path,
    status: log.status,
    duration: log.duration,
    timestamp: log.timestamp,
    user_agent: log.userAgent ?? null,
    request_fingerprint: log.requestFingerprint ?? null,
    is_duplicate: log.isDuplicate,
    duplicate_of: log.duplicateOf ?? null,
    duplicate_count: log.duplicateCount,
    operations_json: JSON.stringify(log.operations ?? []),
    ip: log.ip ?? null,
    country: log.country ?? null,
    platform: log.platform ?? null,
    device: log.device ?? null,
    browser: log.browser ?? null,
    error_type: log.errorType ?? null,
    error_message: log.errorMessage ?? null,
  };
}

function fromStoredLog(row: StoredLog): ApiRequestLog {
  return {
    id: row.id,
    method: row.method,
    path: row.path,
    status: row.status,
    duration: Number(row.duration),
    timestamp: Number(row.timestamp),
    userAgent: row.user_agent ?? undefined,
    requestFingerprint: row.request_fingerprint ?? undefined,
    isDuplicate: row.is_duplicate,
    duplicateOf: row.duplicate_of ?? undefined,
    duplicateCount: row.duplicate_count,
    operations: JSON.parse(row.operations_json),
    ip: row.ip ?? undefined,
    country: row.country ?? undefined,
    platform: row.platform ?? undefined,
    device: row.device ?? undefined,
    browser: row.browser ?? undefined,
    errorType: row.error_type ?? undefined,
    errorMessage: row.error_message ?? undefined,
  };
}

export async function reserveRequest(
  requestId: string,
  fingerprint: string,
  timestamp: number,
): Promise<DuplicateReservation> {
  const client = await postgres.connect();

  try {
    await client.query("BEGIN");

    // Serialize reservations for the same fingerprint across instances.
    await client.query(
      `SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`,
      [fingerprint],
    );

    await client.query(
      `DELETE FROM api_request_reservations
       WHERE timestamp < $1`,
      [timestamp - DUPLICATE_WINDOW_MS],
    );

    const matchesResult = await client.query<{
      request_id: string;
      timestamp: number | string;
    }>(
      `SELECT request_id, timestamp
       FROM api_request_reservations
       WHERE fingerprint = $1
         AND timestamp >= $2
         AND timestamp <= $3
       ORDER BY timestamp ASC`,
      [
        fingerprint,
        timestamp - DUPLICATE_WINDOW_MS,
        timestamp,
      ],
    );

    await client.query(
      `INSERT INTO api_request_reservations (
         request_id,
         fingerprint,
         timestamp
       ) VALUES ($1, $2, $3)`,
      [requestId, fingerprint, timestamp],
    );

    const matches = matchesResult.rows;

    const result: DuplicateReservation =
      matches.length === 0
        ? {
            isDuplicate: false,
            duplicateCount: 0,
          }
        : {
            isDuplicate: true,
            duplicateOf: matches[0].request_id,
            duplicateCount: matches.length,
          };

    await client.query("COMMIT");

    return result;
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch (rollbackError) {
      console.error("REQUEST RESERVATION ROLLBACK FAILED:", {
        errorName:
          rollbackError instanceof Error
            ? rollbackError.name
            : "UnknownError",
      });
    }

    throw error;
  } finally {
    client.release();
  }
}

export async function addRequestLog(
  log: ApiRequestLog,
): Promise<void> {
  const client = await postgres.connect();

  try {
    await client.query("BEGIN");

    const stored = toStoredLog(log);

    await client.query(
      `INSERT INTO api_request_logs (
         id, method, path, status, duration, timestamp,
         user_agent, request_fingerprint, is_duplicate,
         duplicate_of, duplicate_count, operations_json,
         ip, country, platform, device, browser,
         error_type, error_message
       ) VALUES (
         $1, $2, $3, $4, $5, $6,
         $7, $8, $9, $10, $11, $12,
         $13, $14, $15, $16, $17,
         $18, $19
       )
       ON CONFLICT (id) DO UPDATE SET
         method = EXCLUDED.method,
         path = EXCLUDED.path,
         status = EXCLUDED.status,
         duration = EXCLUDED.duration,
         timestamp = EXCLUDED.timestamp,
         user_agent = EXCLUDED.user_agent,
         request_fingerprint = EXCLUDED.request_fingerprint,
         is_duplicate = EXCLUDED.is_duplicate,
         duplicate_of = EXCLUDED.duplicate_of,
         duplicate_count = EXCLUDED.duplicate_count,
         operations_json = EXCLUDED.operations_json,
         ip = EXCLUDED.ip,
         country = EXCLUDED.country,
         platform = EXCLUDED.platform,
         device = EXCLUDED.device,
         browser = EXCLUDED.browser,
         error_type = EXCLUDED.error_type,
         error_message = EXCLUDED.error_message`,
      [
        stored.id, stored.method, stored.path, stored.status,
        stored.duration, stored.timestamp, stored.user_agent,
        stored.request_fingerprint, stored.is_duplicate,
        stored.duplicate_of, stored.duplicate_count, stored.operations_json,
        stored.ip, stored.country, stored.platform, stored.device, stored.browser,
        stored.error_type, stored.error_message,
      ],
    );

    await client.query(
      `DELETE FROM api_request_logs
       WHERE id IN (
         SELECT id
         FROM api_request_logs
         ORDER BY timestamp DESC
         OFFSET $1
       )`,
      [MAX_LOGS],
    );

    await client.query("COMMIT");

    console.log("AGENT STORE: Request log persisted", {
      id: log.id,
      path: log.path,
      status: log.status,
    });
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch (rollbackError) {
      console.error("REQUEST LOG ROLLBACK FAILED:", {
        errorName:
          rollbackError instanceof Error
            ? rollbackError.name
            : "UnknownError",
      });
    }

    throw error;
  } finally {
    client.release();
  }
}

export async function getRequestLogs(): Promise<ApiRequestLog[]> {
  const client = await postgres.connect();

  try {
    const result = await client.query<StoredLog>(
      `SELECT *
       FROM api_request_logs
       ORDER BY timestamp DESC
       LIMIT $1`,
      [MAX_LOGS],
    );

    return result.rows.map(fromStoredLog);
  } finally {
    client.release();
  }
}

export async function getRequestLogsPaginated(
  limit: number,
  offset: number,
): Promise<{ logs: ApiRequestLog[]; total: number }> {
  const client = await postgres.connect();

  try {
    const [logsResult, countResult] = await Promise.all([
      client.query<StoredLog>(
        `SELECT *
         FROM api_request_logs
         ORDER BY timestamp DESC
         LIMIT $1 OFFSET $2`,
        [limit, offset],
      ),
      client.query<{ total: string }>(
        `SELECT COUNT(*) AS total FROM api_request_logs`,
      ),
    ]);

    return {
      logs: logsResult.rows.map(fromStoredLog),
      total: Number(countResult.rows[0]?.total ?? 0),
    };
  } finally {
    client.release();
  }
}

export async function clearRequestLogs(): Promise<void> {
  const client = await postgres.connect();

  try {
    await client.query("BEGIN");

    await client.query("DELETE FROM api_request_logs");
    await client.query("DELETE FROM api_request_reservations");

    await client.query("COMMIT");
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch (rollbackError) {
      console.error("REQUEST LOG CLEAR ROLLBACK FAILED:", {
        errorName:
          rollbackError instanceof Error
            ? rollbackError.name
            : "UnknownError",
      });
    }

    throw error;
  } finally {
    client.release();
  }
}

export async function getRequestLogCount(): Promise<number> {
  const client = await postgres.connect();

  try {
    const result = await client.query<{ total: number | string }>(
      `SELECT COUNT(*) AS total
       FROM api_request_logs`,
    );

    return Number(result.rows[0]?.total ?? 0);
  } finally {
    client.release();
  }
}
