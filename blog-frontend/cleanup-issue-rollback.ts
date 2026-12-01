
import { loadEnvConfig } from "@next/env";

async function main() {
  loadEnvConfig(process.cwd());

  const testUrl = process.env.AGENT_TEST_DATABASE_URL;
  const productionUrl = process.env.DATABASE_URL;

  if (!testUrl || !productionUrl) {
    throw new Error("Database configuration is missing.");
  }

  if (new URL(testUrl).hostname === new URL(productionUrl).hostname) {
    throw new Error("Safety check failed: database hosts match.");
  }

  process.env.DATABASE_URL = testUrl;

  const { postgres } = await import("@/agent/runtime/postgres");

  const prefix =
    "/api/issue-rollback-622426718ddd46c19a8e63a81a82dd5b-";

  const expectedCount = 279;
  const client = await postgres.connect();

  try {
    await client.query("BEGIN");

    const countResult = await client.query(
      `SELECT COUNT(*)::int AS count
       FROM agent_issues
       WHERE LEFT(
         record_json::jsonb ->> 'apiPath',
         LENGTH($1)
       ) = $1`,
      [prefix],
    );

    const actualCount = countResult.rows[0]?.count;

    console.log("Matching records before cleanup:", actualCount);

    if (actualCount !== expectedCount) {
      throw new Error(
        `Safety check failed: expected ${expectedCount} records, found ${actualCount}.`,
      );
    }

    const deleteResult = await client.query(
      `DELETE FROM agent_issues
       WHERE LEFT(
         record_json::jsonb ->> 'apiPath',
         LENGTH($1)
       ) = $1
       RETURNING id`,
      [prefix],
    );

    const deletedCount = deleteResult.rows.length;

    if (deletedCount !== expectedCount) {
      throw new Error(
        `Deletion verification failed: expected ${expectedCount}, deleted ${deletedCount}.`,
      );
    }

    await client.query("COMMIT");

    console.log("\n--- CLEANUP RESULT ---");
    console.log({
      expectedCount,
      deletedCount,
      result: "PASS",
    });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);

    console.error("CLEANUP FAILED — TRANSACTION ROLLED BACK:", {
      message:
        error instanceof Error ? error.message : "Unknown error",
    });

    process.exitCode = 1;
  } finally {
    client.release();
    await postgres.end();
  }
}

main().catch((error) => {
  console.error("EXECUTION FAILED:", {
    message: error instanceof Error ? error.message : "Unknown error",
  });

  process.exitCode = 1;
});
