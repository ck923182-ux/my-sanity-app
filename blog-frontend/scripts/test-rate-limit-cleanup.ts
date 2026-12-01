import { randomUUID, createHmac } from "node:crypto";
import nextEnv from "@next/env";

const { loadEnvConfig } = nextEnv;
async function main() {
  loadEnvConfig(process.cwd());

  const testDatabaseUrl = process.env.AGENT_TEST_DATABASE_URL;
  const productionDatabaseUrl = process.env.DATABASE_URL;

  if (!testDatabaseUrl || !productionDatabaseUrl) {
    throw new Error("Database configuration is missing.");
  }

  const testUrl = new URL(testDatabaseUrl);
  const productionUrl = new URL(productionDatabaseUrl);

  if (
    testDatabaseUrl === productionDatabaseUrl ||
    testUrl.hostname === productionUrl.hostname
  ) {
    throw new Error(
      "STOP: Test and production database endpoints must be different.",
    );
  }

  // Ensure the PostgreSQL runtime connects to the testing branch.
  process.env.DATABASE_URL = testDatabaseUrl;

  process.env.BETTER_AUTH_SECRET =
    "test-secret-for-rate-limiter-testing-only-123456789";

  const postgresUrl = new URL("../agent/runtime/postgres.ts", import.meta.url);
  const { postgres } = await import(postgresUrl.href);

  const rateLimiterUrl = new URL(
    "../agent/runtime/rate-limiter.ts",
    import.meta.url,
  );
  const { consumeRateLimit } = await import(rateLimiterUrl.href);

  const testId = randomUUID();
  const prefix = `rate-cleanup-${testId}-`;
  const now = Date.now();

  const cleanupUser = `cleanup-admin-${testId}`;
  const cleanupBucket = `cleanup-test-${testId}`;
  const limitUser = `limit-admin-${testId}`;
  const limitBucket = `limit-test-${testId}`;

  const getBucketKey = (userId: string, bucket: string) =>
    createHmac("sha256", process.env.BETTER_AUTH_SECRET!)
      .update(`${userId}:${bucket}`)
      .digest("hex");

  const rateLimitKeys = [
    getBucketKey(cleanupUser, cleanupBucket),
    getBucketKey(limitUser, limitBucket),
  ];

  try {
    const client = await postgres.connect();

    try {
      // Ensure the cleanup test has no pre-existing rows
      // with an earlier expiry that could affect its assertions.
      const existing = await client.query(
        `SELECT COUNT(*) AS count
         FROM agent_rate_limits
         WHERE expires_at <= 2`,
      );

      if (Number(existing.rows[0]?.count ?? 0) !== 0) {
        throw new Error(
          "Test aborted: pre-existing expired test-range records found.",
        );
      }

      // Insert 501 expired buckets with the earliest test expiry.
      await client.query(
        `INSERT INTO agent_rate_limits (
          bucket_key,
          window_started_at,
          request_count,
          expires_at
        )
        SELECT
          $1 || 'expired-' || series::text,
          $2,
          5,
          2
        FROM generate_series(1, 501) AS series`,
        [prefix, now - 120_000],
      );

      // Insert one active bucket.
      await client.query(
        `INSERT INTO agent_rate_limits (
          bucket_key,
          window_started_at,
          request_count,
          expires_at
        )
        VALUES ($1, $2, 1, $3)`,
        [`${prefix}active`, now, now + 60_000],
      );
    } finally {
      client.release();
    }

    // First request triggers cleanup.
    const firstRequest = await consumeRateLimit(
      cleanupUser,
      cleanupBucket,
      5,
      60_000,
    );

    const checkClient = await postgres.connect();

    let expiredAfterFirstCleanup: number;
    let activeBucketPreserved: boolean;

    try {
      const expired = await checkClient.query(
        `SELECT COUNT(*) AS count
         FROM agent_rate_limits
         WHERE bucket_key LIKE $1`,
        [`${prefix}expired-%`],
      );

      expiredAfterFirstCleanup = Number(expired.rows[0].count);

      const active = await checkClient.query(
        `SELECT bucket_key
         FROM agent_rate_limits
         WHERE bucket_key = $1`,
        [`${prefix}active`],
      );

      activeBucketPreserved = active.rows.length === 1;
    } finally {
      checkClient.release();
    }

    // Add another expired bucket.
    const insertClient = await postgres.connect();

    try {
      await insertClient.query(
        `INSERT INTO agent_rate_limits (
          bucket_key,
          window_started_at,
          request_count,
          expires_at
        )
        VALUES ($1, $2, 1, 2)`,
        [`${prefix}extra`, now - 120_000],
      );
    } finally {
      insertClient.release();
    }

    // Cleanup interval should prevent another cleanup immediately.
    await consumeRateLimit(cleanupUser, cleanupBucket, 5, 60_000);

    const secondCheckClient = await postgres.connect();

    let expiredAfterSecondRequest: number;

    try {
      const expired = await secondCheckClient.query(
        `SELECT COUNT(*) AS count
         FROM agent_rate_limits
         WHERE bucket_key LIKE $1
           AND expires_at <= $2`,
        [`${prefix}%`, Date.now()],
      );

      expiredAfterSecondRequest = Number(expired.rows[0].count);
    } finally {
      secondCheckClient.release();
    }

    // Verify normal rate limiting still works.
    const limitedFirst = await consumeRateLimit(
      limitUser,
      limitBucket,
      1,
      60_000,
    );

    const limitedSecond = await consumeRateLimit(
      limitUser,
      limitBucket,
      1,
      60_000,
    );

    const passed =
      firstRequest.allowed &&
      expiredAfterFirstCleanup === 1 &&
      activeBucketPreserved &&
      expiredAfterSecondRequest === 2 &&
      limitedFirst.allowed &&
      !limitedSecond.allowed;

    console.log("\n--- RATE LIMIT CLEANUP TEST ---");

    console.log({
      firstRequestAllowed: firstRequest.allowed,
      expiredAfterFirstCleanup,
      activeBucketPreserved,
      expiredAfterSecondRequest,
      cleanupIntervalRespected: expiredAfterSecondRequest === 2,
      rateLimitingStillWorks: limitedFirst.allowed && !limitedSecond.allowed,
      result: passed ? "PASS" : "FAIL",
    });

    if (!passed) {
      process.exitCode = 1;
    }
  } finally {
    const cleanupClient = await postgres.connect();

    try {
      await cleanupClient.query(
        `DELETE FROM agent_rate_limits
         WHERE bucket_key LIKE $1
            OR bucket_key = ANY($2::text[])`,
        [`${prefix}%`, rateLimitKeys],
      );
    } finally {
      cleanupClient.release();
    }

    await postgres.end();
  }
}

main().catch((error) => {
  console.error("RATE LIMIT CLEANUP TEST FAILED:", error);
  process.exitCode = 1;
});
