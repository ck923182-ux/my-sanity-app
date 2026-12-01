import { randomUUID } from "node:crypto";
import nextEnv from "@next/env";

const { loadEnvConfig } = nextEnv;
async function main() {
  loadEnvConfig(process.cwd());

  const testDatabaseUrl = process.env.AGENT_TEST_DATABASE_URL;
  const productionDatabaseUrl = process.env.DATABASE_URL;

  if (!testDatabaseUrl || !productionDatabaseUrl) {
    throw new Error(
      "Both AGENT_TEST_DATABASE_URL and DATABASE_URL must be configured.",
    );
  }

  const testEndpoint = new URL(testDatabaseUrl).hostname;
  const productionEndpoint = new URL(productionDatabaseUrl).hostname;

  if (testEndpoint === productionEndpoint) {
    throw new Error(
      "Safety check failed: test and production database endpoints must differ.",
    );
  }

  // Force all dynamically imported application stores to use testing Neon.
  process.env.DATABASE_URL = testDatabaseUrl;

  const suffix = randomUUID().replace(/-/g, "");
  const testLogId = `request-log-rollback-${suffix}`;
  const triggerName = `fail_request_log_delete_${suffix}`;
  const functionName = `fail_request_log_delete_fn_${suffix}`;

  let postgres: typeof import("../agent/runtime/postgres").postgres | undefined;

  let triggerCreated = false;
  let functionCreated = false;

  try {
    const postgresUrl = new URL(
      "../agent/runtime/postgres.ts",
      import.meta.url,
    );

    const database = await import(postgresUrl.href);
    const databasePostgres = database.postgres;

    postgres = databasePostgres;

    const { addRequestLog, getRequestLogs, getRequestLogCount } =
      await import("../agent/store");

    // Capture the existing database state before the test.
    const originalLogs = await getRequestLogs();
    const originalCount = await getRequestLogCount();

    const originalSnapshot = JSON.stringify(originalLogs);

    console.log("INITIAL REQUEST-LOG STATE:", {
      count: originalCount,
      retrievedLogs: originalLogs.length,
    });

    // Create a statement-level trigger.
    // PostgreSQL executes it even if the DELETE affects zero rows.
    await databasePostgres.query(`
      CREATE OR REPLACE FUNCTION public."${functionName}"()
      RETURNS trigger
      LANGUAGE plpgsql
      AS $$
      BEGIN
        RAISE EXCEPTION 'EXPECTED REQUEST LOG CLEANUP FAILURE';
      END;
      $$;
    `);

    functionCreated = true;

await databasePostgres.query(`
        CREATE TRIGGER "${triggerName}"
      BEFORE DELETE ON public.api_request_logs
      FOR EACH STATEMENT
      EXECUTE FUNCTION public."${functionName}"();
    `);

    triggerCreated = true;

    let transactionFailed = false;
    let expectedFailureVerified = false;

    try {
      await addRequestLog({
        id: testLogId,
        method: "GET",
        path: "/api/request-log-rollback-test",
        status: 200,
        duration: 25,
        timestamp: Date.now() + 60_000,
        isDuplicate: false,
        duplicateCount: 0,
        operations: [],
      });
    } catch (error) {
      transactionFailed = true;

      const message = error instanceof Error ? error.message : "Unknown error";

      expectedFailureVerified = message.includes(
        "EXPECTED REQUEST LOG CLEANUP FAILURE",
      );

      console.log("EXPECTED REQUEST-LOG TRANSACTION FAILURE:", {
        errorName: error instanceof Error ? error.name : "UnknownError",
        expectedFailureVerified,
      });
    }

    // Verify that the failed transaction did not change existing data.
    const logsAfterFailure = await getRequestLogs();
    const countAfterFailure = await getRequestLogCount();

    const originalLogsPreserved =
      JSON.stringify(logsAfterFailure) === originalSnapshot;

    const countPreserved = countAfterFailure === originalCount;

    const newLogRolledBack = !logsAfterFailure.some(
      (log) => log.id === testLogId,
    );

    const passed =
      transactionFailed &&
      expectedFailureVerified &&
      originalLogsPreserved &&
      countPreserved &&
      newLogRolledBack;

    console.log("\n--- NEON REQUEST-LOG ROLLBACK TEST ---");

    console.log({
      transactionFailed,
      expectedFailureVerified,
      originalLogsPreserved,
      countPreserved,
      newLogRolledBack,
      countBefore: originalCount,
      countAfter: countAfterFailure,
      retrievedLogsBefore: originalLogs.length,
      retrievedLogsAfter: logsAfterFailure.length,
      result: passed ? "PASS" : "FAIL",
    });

    if (!passed) {
      process.exitCode = 1;
    }
  } finally {
    if (postgres) {
      // Remove the trigger before removing its function.
      if (triggerCreated) {
        await postgres
          .query(
            `DROP TRIGGER IF EXISTS "${triggerName}" ON public.api_request_logs`,
          )
          .catch(() => {
            process.exitCode = 1;
            console.error("Failed to remove temporary request-log trigger.");
          });
      }

      if (functionCreated) {
        await postgres
          .query(`DROP FUNCTION IF EXISTS public."${functionName}"()`)
          .catch(() => {
            process.exitCode = 1;
            console.error(
              "Failed to remove temporary request-log trigger function.",
            );
          });
      }

      // Remove only this test's record, if it was unexpectedly persisted.
      await postgres
        .query(`DELETE FROM public.api_request_logs WHERE id = $1`, [testLogId])
        .catch(() => {
          process.exitCode = 1;
          console.error("Failed to clean up the test request log.");
        });

      await postgres.end();

      console.log("Neon PostgreSQL pool closed.");
    }
  }
}

main().catch((error) => {
  console.error("TEST EXECUTION FAILED:", {
    errorName: error instanceof Error ? error.name : "UnknownError",
    message: error instanceof Error ? error.message : "Unknown error",
  });

  process.exitCode = 1;
});
