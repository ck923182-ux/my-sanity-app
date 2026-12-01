import nextEnv from "@next/env";
import { Pool } from "@neondatabase/serverless";

const { loadEnvConfig } = nextEnv;
loadEnvConfig(process.cwd());

const testUrl = process.env.AGENT_TEST_DATABASE_URL;
const productionUrl = process.env.DATABASE_URL;

if (!testUrl || !productionUrl) {
  throw new Error("Required database environment variables are missing.");
}

const testHost = new URL(testUrl).hostname;
const productionHost = new URL(productionUrl).hostname;

if (testHost === productionHost) {
  throw new Error("SAFETY STOP: Test and production database hosts match.");
}

const approvedPrefix =
  "/api/issue-rollback-63b6a5cd6633457e8d8666d226877e65-";

const pool = new Pool({
  connectionString: testUrl,
  max: 1,
});

const client = await pool.connect();

try {
  await client.query("BEGIN");

  const before = await client.query(
    `
      SELECT COUNT(*)::int AS matching_records
      FROM agent_issues
      WHERE record_json::jsonb ->> 'apiPath' LIKE $1
    `,
    [`${approvedPrefix}%`],
  );

  const matchingRecords = before.rows[0].matching_records;

  console.log("Matching records before cleanup:", matchingRecords);

  if (matchingRecords !== 106) {
    throw new Error(
      `SAFETY STOP: Expected 106 records, found ${matchingRecords}.`,
    );
  }

  const deleted = await client.query(
    `
      DELETE FROM agent_issues
      WHERE record_json::jsonb ->> 'apiPath' LIKE $1
    `,
    [`${approvedPrefix}%`],
  );

  console.log("Deleted records:", deleted.rowCount);

  if (deleted.rowCount !== 106) {
    throw new Error(
      `SAFETY STOP: Expected to delete 106 records, deleted ${deleted.rowCount}.`,
    );
  }

  await client.query("COMMIT");

  const after = await client.query(
    `
      SELECT COUNT(*)::int AS remaining_records
      FROM agent_issues
      WHERE record_json::jsonb ->> 'apiPath' LIKE $1
    `,
    [`${approvedPrefix}%`],
  );

  console.log("Remaining matching records:", after.rows[0].remaining_records);
  console.log(
    after.rows[0].remaining_records === 0
      ? "CLEANUP RESULT: PASS"
      : "CLEANUP RESULT: VERIFICATION FAILED",
  );

  if (after.rows[0].remaining_records !== 0) {
    process.exitCode = 1;
  }
} catch (error) {
  await client.query("ROLLBACK").catch(() => {});
  console.error("CLEANUP FAILED:", error.message);
  process.exitCode = 1;
} finally {
  client.release();
  await pool.end();
}
