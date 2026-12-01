
import "server-only";

import { createHmac } from "node:crypto";
import { postgres } from "@/agent/runtime/postgres";

export type RateLimitResult = {
  allowed: boolean;
  limit: number;
  remaining: number;
  retryAfter: number;
};

type RateLimitRow = {
  request_count: number;
  expires_at: number | string;
};

const CLEANUP_INTERVAL_MS = 5 * 60 * 1000;
const CLEANUP_BATCH_SIZE = 500;

let lastCleanupAt = 0;

export async function consumeRateLimit(
  userId: string,
  bucket: string,
  limit: number,
  windowMs: number,
): Promise<RateLimitResult> {
  const secret = process.env.BETTER_AUTH_SECRET;

  if (!secret || secret.length < 32) {
    throw new Error("Rate limiter configuration is invalid.");
  }

  if (
    !userId ||
    !bucket ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    !Number.isInteger(windowMs) ||
    windowMs < 1
  ) {
    throw new Error("Invalid rate limit configuration.");
  }

  const bucketKey = createHmac("sha256", secret)
    .update(`${userId}:${bucket}`)
    .digest("hex");

  const now = Date.now();
  const shouldCleanup = now - lastCleanupAt >= CLEANUP_INTERVAL_MS;

  const client = await postgres.connect();

  try {
    await client.query("BEGIN");

    if (shouldCleanup) {
      await client.query(
        `DELETE FROM agent_rate_limits
         WHERE bucket_key IN (
           SELECT bucket_key
           FROM agent_rate_limits
           WHERE expires_at <= $1
           ORDER BY expires_at ASC
           LIMIT $2
         )`,
        [now, CLEANUP_BATCH_SIZE],
      );
    }

    await client.query(
      `INSERT INTO agent_rate_limits (
        bucket_key,
        window_started_at,
        request_count,
        expires_at
      )
      VALUES ($1, $2, 0, $3)
      ON CONFLICT (bucket_key) DO NOTHING`,
      [bucketKey, now, now + windowMs],
    );

    const result = await client.query<RateLimitRow>(
      `SELECT request_count, expires_at
       FROM agent_rate_limits
       WHERE bucket_key = $1
       FOR UPDATE`,
      [bucketKey],
    );

    const row = result.rows[0];

    if (!row) {
      throw new Error("Rate limit record could not be loaded.");
    }

    const expiresAt = Number(row.expires_at);

    let rateLimitResult: RateLimitResult;

    if (expiresAt <= now) {
      await client.query(
        `UPDATE agent_rate_limits
         SET window_started_at = $2,
             request_count = 1,
             expires_at = $3
         WHERE bucket_key = $1`,
        [bucketKey, now, now + windowMs],
      );

      rateLimitResult = {
        allowed: true,
        limit,
        remaining: limit - 1,
        retryAfter: Math.ceil(windowMs / 1000),
      };
    } else if (row.request_count >= limit) {
      rateLimitResult = {
        allowed: false,
        limit,
        remaining: 0,
        retryAfter: Math.max(
          1,
          Math.ceil((expiresAt - now) / 1000),
        ),
      };
    } else {
      await client.query(
        `UPDATE agent_rate_limits
         SET request_count = request_count + 1
         WHERE bucket_key = $1`,
        [bucketKey],
      );

      rateLimitResult = {
        allowed: true,
        limit,
        remaining: Math.max(0, limit - row.request_count - 1),
        retryAfter: Math.max(
          1,
          Math.ceil((expiresAt - now) / 1000),
        ),
      };
    }

    await client.query("COMMIT");

    if (shouldCleanup) {
      lastCleanupAt = now;
    }

    return rateLimitResult;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}
