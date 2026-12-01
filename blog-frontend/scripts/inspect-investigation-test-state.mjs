import nextEnv from "@next/env";
import { Pool } from "@neondatabase/serverless";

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

    const summary = await pool.query(`
      SELECT
        COUNT(*)::int AS total_investigations,
        COUNT(*) FILTER (
          WHERE id LIKE 'rollback-test-%'
        )::int AS rollback_test_records
      FROM public.agent_investigations
    `);

    const testRecords = await pool.query(`
      SELECT id, api_path, status, created_at
      FROM public.agent_investigations
      WHERE id LIKE 'rollback-test-%'
      ORDER BY created_at DESC
      LIMIT 30
    `);

    console.log("\n--- TEST DATABASE CONNECTION ---");
    console.log(connection.rows);

    console.log("\n--- INVESTIGATION SUMMARY ---");
    console.log(summary.rows);

    console.log("\n--- EXISTING ROLLBACK TEST RECORDS (MAX 30) ---");
    console.log(testRecords.rows);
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
