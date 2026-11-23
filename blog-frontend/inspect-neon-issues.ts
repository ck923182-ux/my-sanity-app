
import { loadEnvConfig } from "@next/env";

async function main() {
  loadEnvConfig(process.cwd());

  const testUrl = process.env.AGENT_TEST_DATABASE_URL;
  const productionUrl = process.env.DATABASE_URL;

  if (!testUrl || !productionUrl) {
    throw new Error("Database configuration is missing.");
  }

  if (new URL(testUrl).hostname === new URL(productionUrl).hostname) {
    throw new Error("Testing and production database hosts match.");
  }

  process.env.DATABASE_URL = testUrl;

  const { postgres } = await import("@/agent/runtime/postgres");

  try {
    const prefix =
      "/api/issue-rollback-622426718ddd46c19a8e63a81a82dd5b-";

    // Count only records belonging to this specific test run.
    const count = await postgres.query(
      `SELECT COUNT(*)::int AS count
       FROM agent_issues
       WHERE record_json::jsonb ->> 'apiPath' LIKE $1`,
      [`${prefix}%`],
    );

    // Find foreign keys in other tables referencing agent_issues.
    const foreignKeys = await postgres.query(`
      SELECT
        child.relname AS referencing_table,
        constraint_info.conname AS constraint_name,
        pg_get_constraintdef(constraint_info.oid) AS definition
      FROM pg_constraint constraint_info
      JOIN pg_class parent
        ON parent.oid = constraint_info.confrelid
      JOIN pg_class child
        ON child.oid = constraint_info.conrelid
      JOIN pg_namespace ns
        ON ns.oid = parent.relnamespace
      WHERE parent.relname = 'agent_issues'
        AND ns.nspname = current_schema()
        AND constraint_info.contype = 'f'
    `);

    // Check for leftover temporary triggers.
    const triggers = await postgres.query(`
      SELECT t.tgname
      FROM pg_trigger t
      JOIN pg_class c ON c.oid = t.tgrelid
      WHERE c.relname = 'agent_issues'
        AND NOT t.tgisinternal
        AND t.tgname LIKE 'fail_issue_cleanup_%'
    `);

    console.log("\n--- TEMPORARY ISSUE COUNT ---");
    console.log(count.rows);

    console.log("\n--- FOREIGN KEYS REFERENCING AGENT_ISSUES ---");
    console.log(foreignKeys.rows);

    console.log("\n--- TEMPORARY TRIGGERS ---");
    console.log(triggers.rows);
  } finally {
    await postgres.end();
  }
}

main().catch((error) => {
  console.error("INSPECTION FAILED:", {
    message: error instanceof Error ? error.message : "Unknown error",
  });

  process.exitCode = 1;
});
