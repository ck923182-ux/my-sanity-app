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
      substring(api_path FROM '^/api/issue-rollback-([0-9a-f]+)-') AS run_id,
      COUNT(*)::int AS total_records,
      COUNT(*) FILTER (
        WHERE api_path ~ '-seed-[0-9]+$'
      )::int AS seed_records,
      COUNT(*) FILTER (
        WHERE api_path ~ '-rollback$'
      )::int AS rollback_records,
      MIN(
        (regexp_match(api_path, '-seed-([0-9]+)$'))[1]::int
      ) AS minimum_seed,
      MAX(
        (regexp_match(api_path, '-seed-([0-9]+)$'))[1]::int
      ) AS maximum_seed
    FROM (
      SELECT record_json::jsonb ->> 'apiPath' AS api_path
      FROM agent_issues
      WHERE record_json::jsonb ->> 'apiPath'
        LIKE '/api/issue-rollback-%'
    ) AS issue_records
    GROUP BY run_id
    ORDER BY run_id
  `);

  console.log("--- ISSUE ROLLBACK RUN SUMMARY ---");
  console.log(result.rows);
} finally {
  await pool.end();
}
