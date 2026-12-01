
import { loadEnvConfig } from "@next/env";
import { Pool } from "@neondatabase/serverless";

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
      "Safety check failed: testing and production endpoints must differ.",
    );
  }

  const pool = new Pool({
    connectionString: testDatabaseUrl,
    max: 1,
  });

  const legacyIssueIds = [
    "5bdc3ef2-9e6d-40e9-9714-6d9c34b26a02",
  ];

  const legacyInvestigationIds = [
    "1f2090a8-3444-4390-94cc-e63238c20527",
    "1b08f595-21ec-425d-83ff-c2557f705fd0",
    "d366d098-c5d0-4395-af02-bd30b62fa32c",
    "512387b3-b9e2-46e8-aff0-edeb2847a1f8",
  ];

  try {
    const connection = await pool.query(`
      SELECT
        current_database() AS database_name,
        current_user AS connected_user,
        inet_server_addr()::text AS server_address
    `);

    console.log("\n--- NEON CONNECTION ---");
    console.log(connection.rows);

    const migrations = await pool.query(`
      SELECT migration_id, completed_at
      FROM public.agent_history_migrations
      ORDER BY completed_at ASC
    `);

    console.log("\n--- HISTORY MIGRATION MARKERS ---");
    console.log(migrations.rows);

    const issues = await pool.query(
      `
        SELECT id, fingerprint, status, latest_investigation_id
        FROM public.agent_issues
        WHERE id = ANY($1::text[])
        ORDER BY id
      `,
      [legacyIssueIds],
    );

    console.log("\n--- LEGACY ISSUE RECORD MATCHES ---");
    console.log(issues.rows);

    const investigations = await pool.query(
      `
        SELECT id, api_path, status, task_id, created_at
        FROM public.agent_investigations
        WHERE id = ANY($1::text[])
        ORDER BY id
      `,
      [legacyInvestigationIds],
    );

    console.log("\n--- LEGACY INVESTIGATION RECORD MATCHES ---");
    console.log(investigations.rows);

    const issueIdsFound = new Set(
      issues.rows.map((row) => row.id),
    );

    const investigationIdsFound = new Set(
      investigations.rows.map((row) => row.id),
    );

    const migrationMarkerFound = migrations.rows.some(
      (row) => row.migration_id === "json-history-to-sqlite-v1",
    );

    console.log("\n--- LEGACY HISTORY VERIFICATION ---");

    console.log({
      migrationMarkerFound,
      expectedIssueCount: legacyIssueIds.length,
      foundIssueCount: issueIdsFound.size,
      missingIssueIds: legacyIssueIds.filter(
        (id) => !issueIdsFound.has(id),
      ),
      expectedInvestigationCount: legacyInvestigationIds.length,
      foundInvestigationCount: investigationIdsFound.size,
      missingInvestigationIds: legacyInvestigationIds.filter(
        (id) => !investigationIdsFound.has(id),
      ),
    });
  } finally {
    await pool.end();
    console.log("\nNeon inspection connection closed.");
  }
}

main().catch((error: unknown) => {
  console.error("\nNEON HISTORY INSPECTION FAILED:");

  if (error instanceof Error) {
    console.error("Error:", error.message);
  }

  process.exitCode = 1;
});
