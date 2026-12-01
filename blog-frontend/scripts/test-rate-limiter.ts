
import { createHmac } from "node:crypto";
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

  // Force the PostgreSQL runtime to use the testing branch.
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

  const userA = `test-admin-a-${Date.now()}`;
  const userB = `test-admin-b-${Date.now()}`;

  const bucket = "source-ai-test";
  const limit = 5;
  const windowMs = 60_000;

  const getBucketKey = (userId: string) =>
    createHmac("sha256", process.env.BETTER_AUTH_SECRET!)
      .update(`${userId}:${bucket}`)
      .digest("hex");

  const testBucketKeys = [
    getBucketKey(userA),
    getBucketKey(userB),
  ];

  try {
    const firstFive = [];

    for (let i = 0; i < 5; i++) {
      firstFive.push(
        await consumeRateLimit(userA, bucket, limit, windowMs),
      );
    }

    const firstFiveAllowed = firstFive.every(
      (result) => result.allowed,
    );

    const sixthRequest = await consumeRateLimit(
      userA,
      bucket,
      limit,
      windowMs,
    );

    const sixthRequestRejected = !sixthRequest.allowed;

    const retryAfterReturned =
      sixthRequest.retryAfter > 0 &&
      sixthRequest.retryAfter <= 60;

    const independentUser = await consumeRateLimit(
      userB,
      bucket,
      limit,
      windowMs,
    );

    const independentUserAllowed = independentUser.allowed;

    const remainingCorrect =
      firstFive[0].remaining === 4 &&
      firstFive[4].remaining === 0;

    // Simulate expiry without waiting 60 seconds.
    const client = await postgres.connect();

    try {
      await client.query(
        `UPDATE agent_rate_limits
         SET expires_at = $2
         WHERE bucket_key = $1`,
        [getBucketKey(userA), Date.now() - 1],
      );
    } finally {
      client.release();
    }

    const requestAfterExpiry = await consumeRateLimit(
      userA,
      bucket,
      limit,
      windowMs,
    );

    const requestAfterExpiryAllowed =
      requestAfterExpiry.allowed &&
      requestAfterExpiry.remaining === 4;

    const passed =
      firstFiveAllowed &&
      sixthRequestRejected &&
      retryAfterReturned &&
      independentUserAllowed &&
      remainingCorrect &&
      requestAfterExpiryAllowed;

    console.log("\n--- RATE LIMITER TEST ---");

    console.log({
      firstFiveAllowed,
      sixthRequestRejected,
      retryAfterReturned,
      independentUserAllowed,
      remainingCorrect,
      requestAfterExpiryAllowed,
      result: passed ? "PASS" : "FAIL",
    });

    if (!passed) {
      process.exitCode = 1;
    }
  } finally {
    try {
      const client = await postgres.connect();

      try {
        await client.query(
          `DELETE FROM agent_rate_limits
           WHERE bucket_key = ANY($1::text[])`,
          [testBucketKeys],
        );
      } finally {
        client.release();
      }
    } finally {
      await postgres.end();
    }
  }
}

main().catch((error) => {
  console.error("RATE LIMITER TEST FAILED:", error);
  process.exitCode = 1;
});
