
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

// ── P50 / P95 / P99 latency percentiles ─────────────────────────────────────

export type LatencyPercentiles = {
  path: string;
  method: string;
  p50: number;
  p95: number;
  p99: number;
  min: number;
  max: number;
  avg: number;
  sampleSize: number;
};

export async function getLatencyPercentiles(): Promise<LatencyPercentiles[]> {
  const result = await postgres.query<{
    path: string;
    method: string;
    p50: string;
    p95: string;
    p99: string;
    min: string;
    max: string;
    avg: string;
    sample_size: string;
  }>(`
    SELECT
      path,
      method,
      ROUND(PERCENTILE_CONT(0.50) WITHIN GROUP (ORDER BY duration))::int AS p50,
      ROUND(PERCENTILE_CONT(0.95) WITHIN GROUP (ORDER BY duration))::int AS p95,
      ROUND(PERCENTILE_CONT(0.99) WITHIN GROUP (ORDER BY duration))::int AS p99,
      MIN(duration)::int AS min,
      MAX(duration)::int AS max,
      ROUND(AVG(duration))::int AS avg,
      COUNT(*)::int AS sample_size
    FROM api_request_logs
    WHERE path NOT LIKE '/api/agent%'
    GROUP BY path, method
    ORDER BY p95 DESC
  `);

  return result.rows.map((r) => ({
    path: r.path,
    method: r.method,
    p50: Number(r.p50),
    p95: Number(r.p95),
    p99: Number(r.p99),
    min: Number(r.min),
    max: Number(r.max),
    avg: Number(r.avg),
    sampleSize: Number(r.sample_size),
  }));
}

// ── Traffic analytics — requests per hour ───────────────────────────────────

export type TrafficBucket = {
  hour: string;   // ISO string
  requests: number;
  errors: number;
  avgDuration: number;
};

export async function getHourlyTraffic(hours = 24): Promise<TrafficBucket[]> {
  const result = await postgres.query<{
    hour: string;
    requests: string;
    errors: string;
    avg_duration: string;
  }>(`
    SELECT
      TO_CHAR(
        TO_TIMESTAMP(timestamp / 1000) AT TIME ZONE 'UTC',
        'YYYY-MM-DD"T"HH24:00:00"Z"'
      ) AS hour,
      COUNT(*) AS requests,
      COUNT(*) FILTER (WHERE status >= 500) AS errors,
      ROUND(AVG(duration))::int AS avg_duration
    FROM api_request_logs
    WHERE
      path NOT LIKE '/api/agent%'
      AND timestamp >= EXTRACT(EPOCH FROM NOW() - INTERVAL '${hours} hours') * 1000
    GROUP BY hour
    ORDER BY hour ASC
  `);

  return result.rows.map((r) => ({
    hour: r.hour,
    requests: Number(r.requests),
    errors: Number(r.errors),
    avgDuration: Number(r.avg_duration),
  }));
}

// ── Error fingerprinting ─────────────────────────────────────────────────────

export type ErrorFingerprint = {
  errorType: string;
  errorMessage: string;
  path: string;
  method: string;
  occurrences: number;
  firstSeen: number;
  lastSeen: number;
};

export async function getErrorFingerprints(): Promise<ErrorFingerprint[]> {
  const result = await postgres.query<{
    error_type: string;
    error_message: string;
    path: string;
    method: string;
    occurrences: string;
    first_seen: string;
    last_seen: string;
  }>(`
    SELECT
      error_type,
      LEFT(error_message, 200) AS error_message,
      path,
      method,
      COUNT(*) AS occurrences,
      MIN(timestamp) AS first_seen,
      MAX(timestamp) AS last_seen
    FROM api_request_logs
    WHERE error_type IS NOT NULL
    GROUP BY error_type, LEFT(error_message, 200), path, method
    ORDER BY occurrences DESC, last_seen DESC
    LIMIT 100
  `);

  return result.rows.map((r) => ({
    errorType: r.error_type,
    errorMessage: r.error_message ?? "",
    path: r.path,
    method: r.method,
    occurrences: Number(r.occurrences),
    firstSeen: Number(r.first_seen),
    lastSeen: Number(r.last_seen),
  }));
}

// ── Endpoint Explorer — single endpoint deep-dive ───────────────────────────

export type EndpointDetail = {
  path: string;
  method: string;
  recentLogs: ApiRequestLog[];
  callers: { ip: string; country: string; platform: string; browser: string; count: number }[];
  statusBreakdown: { status: number; count: number }[];
};

export async function getEndpointDetail(
  path: string,
  method: string,
  limit = 50,
): Promise<EndpointDetail | null> {
  const client = await postgres.connect();

  try {
    const [logsResult, callersResult, statusResult] = await Promise.all([
      client.query<StoredLog>(
        `SELECT * FROM api_request_logs
         WHERE path = $1 AND method = $2
         ORDER BY timestamp DESC LIMIT $3`,
        [path, method, limit],
      ),
      client.query<{ ip: string; country: string; platform: string; browser: string; count: string }>(
        `SELECT
           COALESCE(ip, 'unknown') AS ip,
           COALESCE(country, 'unknown') AS country,
           COALESCE(platform, 'unknown') AS platform,
           COALESCE(browser, 'unknown') AS browser,
           COUNT(*) AS count
         FROM api_request_logs
         WHERE path = $1 AND method = $2
         GROUP BY ip, country, platform, browser
         ORDER BY count DESC LIMIT 20`,
        [path, method],
      ),
      client.query<{ status: number; count: string }>(
        `SELECT status, COUNT(*) AS count
         FROM api_request_logs
         WHERE path = $1 AND method = $2
         GROUP BY status ORDER BY count DESC`,
        [path, method],
      ),
    ]);

    if (logsResult.rows.length === 0) return null;

    return {
      path,
      method,
      recentLogs: logsResult.rows.map(fromStoredLog),
      callers: callersResult.rows.map((r) => ({
        ip: r.ip,
        country: r.country,
        platform: r.platform,
        browser: r.browser,
        count: Number(r.count),
      })),
      statusBreakdown: statusResult.rows.map((r) => ({
        status: r.status,
        count: Number(r.count),
      })),
    };
  } finally {
    client.release();
  }
}
