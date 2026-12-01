import nextEnv from "@next/env";
import { Pool } from "@neondatabase/serverless";

const { loadEnvConfig } = nextEnv;
loadEnvConfig(process.cwd());

const testUrl = process.env.AGENT_TEST_DATABASE_URL;
const productionUrl = process.env.DATABASE_URL;

if (
  !testUrl ||
  !productionUrl ||
  new URL(testUrl).hostname === new URL(productionUrl).hostname
) {
  throw new Error("Database safety check failed.");
}

const pool = new Pool({ connectionString: testUrl, max: 1 });

try {
  const result = await pool.query(`
    SELECT
      t.tgname AS trigger_name,
      p.proname AS function_name,
      t.tgenabled AS trigger_enabled
    FROM pg_trigger t
    JOIN pg_class c ON c.oid = t.tgrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_proc p ON p.oid = t.tgfoid
    WHERE n.nspname = 'public'
      AND c.relname = 'agent_issues'
      AND (
        t.tgname LIKE 'fail_issue_cleanup_%'
        OR p.proname LIKE 'fail_issue_cleanup_fn_%'
      )
      AND NOT t.tgisinternal
  `);

  console.log("--- ISSUE TEST TRIGGER INSPECTION ---");
  console.log(result.rows);
} finally {
  await pool.end();
}
