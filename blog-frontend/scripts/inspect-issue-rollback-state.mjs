import nextEnv from "@next/env";
import { Pool } from "@neondatabase/serverless";

const { loadEnvConfig } = nextEnv;
loadEnvConfig(process.cwd());

const testUrl = process.env.AGENT_TEST_DATABASE_URL;
const productionUrl = process.env.DATABASE_URL;

if (!testUrl || !productionUrl) {
  throw new Error("Both database URLs must be configured.");
}

if (new URL(testUrl).hostname === new URL(productionUrl).hostname) {
  throw new Error("Safety check failed: test and production hosts match.");
}

const pool = new Pool({
  connectionString: testUrl,
  max: 1,
});

try {
  const result = await pool.query(`
    SELECT
      COUNT(*)::int AS total_issues,
      COUNT(*) FILTER (
        WHERE record_json::jsonb ->> 'apiPath'
          LIKE '/api/issue-rollback-%'
      )::int AS previous_rollback_test_issues
    FROM agent_issues
  `);

  console.log("--- READ-ONLY ISSUE DATABASE INSPECTION ---");
  console.log(result.rows);
} finally {
  await pool.end();
}
