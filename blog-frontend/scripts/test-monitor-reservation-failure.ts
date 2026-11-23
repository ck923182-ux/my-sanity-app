
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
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

  const testHost = new URL(testDatabaseUrl).hostname;
  const productionHost = new URL(productionDatabaseUrl).hostname;

  if (testHost === productionHost) {
    throw new Error(
      "Safety check failed: test and production databases use the same host.",
    );
  }

  // Configure Neon testing branch before importing PostgreSQL modules.
  process.env.DATABASE_URL = testDatabaseUrl;

  const suffix = randomUUID();
  const testPath =
    `/api/test-monitor-investigation-failure-${suffix}`;
  const testUrl = `http://localhost${testPath}`;

  const tempDirectory = fs.mkdtempSync(
    path.join(os.tmpdir(), "agent-monitor-test-"),
  );

  process.env.AGENT_DATABASE_PATH = path.join(
    tempDirectory,
    "test.sqlite",
  );

  process.env.BETTER_AUTH_SECRET =
    "phase-9-4-isolated-test-secret-123456789";

  let db: typeof import("../agent/runtime/database").db | undefined;
  let postgres:
    | typeof import("../agent/runtime/postgres").postgres
    | undefined;

  try {
    const databaseModule = await import("../agent/runtime/database");
    db = databaseModule.db;

    const postgresModule = await import("../agent/runtime/postgres");
    postgres = postgresModule.postgres;

    const { monitorApi } = await import("../agent/runtime/api-monitor");
    const { getRequestLogs } = await import("../agent/store");

    // Simulate issue-store failure in temporary SQLite only.
    db.exec("DROP TABLE agent_issues");

    let handlerExecutionCount = 0;
    const responses: Response[] = [];

    // Three requests reach the automatic-investigation threshold.
    for (let i = 0; i < 3; i++) {
      const response = await monitorApi(
        new Request(testUrl, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            attempt: i + 1,
          }),
        }),
        async () => {
          handlerExecutionCount++;

          return Response.json({
            success: true,
            attempt: i + 1,
          });
        },
      );

      responses.push(response);
    }

    const responseBodies = await Promise.all(
      responses.map((response) => response.json()),
    );

    const logs = await getRequestLogs();

    const matchingLogs = logs.filter(
      (log) => log.path === testPath,
    );

    const passed =
      handlerExecutionCount === 3 &&
      responses.every((response) => response.status === 200) &&
      responseBodies.every((body) => body.success === true) &&
      matchingLogs.length === 3;

    console.log("\n--- AUTOMATIC INVESTIGATION FAILURE TEST ---");

    console.log({
      handlerExecutionCount,
      responseStatuses: responses.map(
        (response) => response.status,
      ),
      logCount: matchingLogs.length,
      result: passed ? "PASS" : "FAIL",
    });

    if (!passed) {
      process.exitCode = 1;
    }
  } finally {
    // Clean up only this test's Neon records.
    if (postgres) {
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
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }

      await postgres.end();
    }

    db?.close();

    fs.rmSync(tempDirectory, {
      recursive: true,
      force: true,
    });
  }
}

main().catch((error) => {
  console.error("TEST EXECUTION FAILED:", error);
  process.exitCode = 1;
});
