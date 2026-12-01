
import nextEnv from "@next/env";
import { Pool } from "@neondatabase/serverless";
import { createHmac } from "node:crypto";

const { loadEnvConfig } = nextEnv;

async function main() {
  loadEnvConfig(process.cwd());

  const testDatabaseUrl = process.env.AGENT_TEST_DATABASE_URL;
  const productionDatabaseUrl = process.env.DATABASE_URL;

  if (!testDatabaseUrl || !productionDatabaseUrl) {
    throw new Error("Both database URLs must be configured.");
  }

  if (
    new URL(testDatabaseUrl).hostname ===
    new URL(productionDatabaseUrl).hostname
  ) {
    throw new Error("Safety check failed: database endpoints must differ.");
  }

  const testPath =
    "/api/test-monitor-handler-failure-7d5483c4-608f-4e16-8bb7-9d62f14e5a42";

  const testBody = JSON.stringify({
    test: "handler-failure",
  });

  const testSecret = "phase-9-4-isolated-test-secret-123456789";

  const testFingerprint = createHmac("sha256", testSecret)
    .update(["POST", testPath, "", testBody].join(":"))
    .digest("hex");

  const pool = new Pool({
    connectionString: testDatabaseUrl,
    max: 1,
  });

  try {
    const connection = await pool.query(`
      SELECT
        current_database() AS database_name,
        current_user AS connected_user
    `);

    const logs = await pool.query(
      `SELECT COUNT(*)::int AS remaining_logs
       FROM public.api_request_logs
       WHERE path = $1`,
      [testPath],
    );

    const reservations = await pool.query(
      `SELECT COUNT(*)::int AS remaining_reservations
       FROM public.api_request_reservations
       WHERE fingerprint = $1`,
      [testFingerprint],
    );

    console.log("\n--- TEST DATABASE CONNECTION ---");
    console.log(connection.rows);

    console.log("\n--- HANDLER FAILURE CLEANUP ---");
    console.log({
      remainingLogs: logs.rows[0].remaining_logs,
      remainingReservations: reservations.rows[0].remaining_reservations,
      result:
        logs.rows[0].remaining_logs === 0 &&
        reservations.rows[0].remaining_reservations === 0
          ? "PASS"
          : "CLEANUP REQUIRED",
    });
  } finally {
    await pool.end();
    console.log("\nRead-only inspection connection closed.");
  }
}

main().catch((error) => {
  console.error("INSPECTION FAILED:", {
    errorName: error instanceof Error ? error.name : "UnknownError",
    message: error instanceof Error ? error.message : "Unknown error",
  });

  process.exitCode = 1;
});
