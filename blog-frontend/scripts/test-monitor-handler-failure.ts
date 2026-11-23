
import { randomUUID } from "node:crypto";
import { loadEnvConfig } from "@next/env";

async function main() {
  loadEnvConfig(process.cwd());

  const testDatabaseUrl = process.env.AGENT_TEST_DATABASE_URL;
  const productionDatabaseUrl = process.env.DATABASE_URL;

  if (!testDatabaseUrl || !productionDatabaseUrl) {
    throw new Error(
      "Both AGENT_TEST_DATABASE_URL and DATABASE_URL must be configured.",
    );
  }

  if (
    new URL(testDatabaseUrl).hostname ===
    new URL(productionDatabaseUrl).hostname
  ) {
    throw new Error(
      "Safety check failed: test and production databases use the same host.",
    );
  }

  // Configure the Neon testing branch before importing database modules.
  process.env.DATABASE_URL = testDatabaseUrl;

  process.env.BETTER_AUTH_SECRET =
    "phase-9-4-isolated-test-secret-123456789";

  const suffix = randomUUID();
  const testPath = `/api/test-monitor-handler-failure-${suffix}`;
  const testUrl = `http://localhost${testPath}`;

  const { postgres } = await import("../agent/runtime/postgres");

  try {
    const { monitorApi } = await import("../agent/runtime/api-monitor");
    const { getRequestLogs } = await import("../agent/store");

    let handlerExecutionCount = 0;

    const expectedError = new Error(
      "Intentional handler failure for monitoring test.",
    );

    let caughtError: unknown;

    try {
      await monitorApi(
        new Request(testUrl, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            test: "handler-failure",
          }),
        }),
        async () => {
          handlerExecutionCount++;
          throw expectedError;
        },
      );
    } catch (error) {
      caughtError = error;
    }

    const logs = await getRequestLogs();

    const matchingLogs = logs.filter(
      (log) => log.path === testPath,
    );

    const failedLog = matchingLogs.find(
      (log) => log.status === 500,
    );

    const passed =
      handlerExecutionCount === 1 &&
      caughtError === expectedError &&
      matchingLogs.length === 1 &&
      failedLog !== undefined;

    console.log("\n--- MONITOR HANDLER FAILURE TEST ---");

    console.log({
      handlerExecutionCount,
      originalErrorPreserved: caughtError === expectedError,
      logCount: matchingLogs.length,
      recordedStatus: failedLog?.status ?? null,
      result: passed ? "PASS" : "FAIL",
    });

    if (!passed) {
      process.exitCode = 1;
    }
  } finally {
    const client = await postgres.connect();

    try {
      await client.query("BEGIN");

      await client.query(
        `DELETE FROM api_request_logs
         WHERE path = $1`,
        [testPath],
      );

      await client.query(
        `DELETE FROM api_request_reservations
         WHERE fingerprint LIKE $1`,
        [`POST:${testPath}:%`],
      );

      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
      await postgres.end();
    }
  }
}

main().catch((error) => {
  console.error("TEST EXECUTION FAILED:", {
    message: error instanceof Error ? error.message : "Unknown error",
  });

  process.exitCode = 1;
});
