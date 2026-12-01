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

  process.env.DATABASE_URL = testDatabaseUrl;

  const suffix = randomUUID().replace(/-/g, "");
  const prefix = `/api/issue-rollback-${suffix}-`;
  const triggerName = `fail_issue_cleanup_${suffix}`;
  const functionName = `fail_issue_cleanup_fn_${suffix}`;

  let postgres: typeof import("../agent/runtime/postgres").postgres | undefined;

  let functionCreated = false;
  let triggerCreated = false;

  try {
    const postgresUrl = new URL(
      "../agent/runtime/postgres.ts",
      import.meta.url,
    );

    const database = await import(postgresUrl.href);
    const databasePostgres = database.postgres;

    postgres = databasePostgres;

    const { upsertIssue, getIssues } = await import("../agent/issue-store");

    // Snapshot all existing issues so we can verify their data remains unchanged.
    const originalIssues = await getIssues();
    const originalIssueSnapshots = new Map(
      originalIssues.map((issue) => [issue.id, JSON.stringify(issue)]),
    );

    const countBefore = originalIssues.length;

    if (countBefore > 500) {
      throw new Error(
        "Unexpected issue count: the issue store exceeds its 500-record limit.",
      );
    }

    // Fill the store to exactly 500 using unique test paths.
    const seedCount = 500 - countBefore;

    for (let i = 1; i <= seedCount; i++) {
      await upsertIssue({
        apiPath: `${prefix}seed-${i}`,
        investigationId: `rollback-seed-${suffix}-${i}`,
        priority: "medium",
      });
    }

    const countBeforeFailure = (await getIssues()).length;

    if (countBeforeFailure !== 500) {
      throw new Error(
        `Expected 500 issues before failure, received ${countBeforeFailure}.`,
      );
    }

    // Create a trigger that forces the retention DELETE to fail.
    await databasePostgres.query(`
  CREATE OR REPLACE FUNCTION "${functionName}"()
      RETURNS trigger
      LANGUAGE plpgsql
      AS $$
      BEGIN
        RAISE EXCEPTION 'EXPECTED ISSUE CLEANUP FAILURE';
      END;
      $$;
    `);

    functionCreated = true;
    await databasePostgres.query(`
  CREATE TRIGGER "${triggerName}"
      BEFORE DELETE ON agent_issues
      FOR EACH ROW
      EXECUTE FUNCTION "${functionName}"();
    `);

    triggerCreated = true;

    let transactionFailed = false;

    try {
      await upsertIssue({
        apiPath: `${prefix}rollback`,
        investigationId: `rollback-investigation-${suffix}`,
        priority: "high",
        bottleneck: {
          name: "Database query",
          duration: 1500,
          percentage: 75,
        },
      });
    } catch (error) {
      transactionFailed = true;

      console.log("EXPECTED ISSUE TRANSACTION FAILURE:", {
        errorName: error instanceof Error ? error.name : "UnknownError",
      });
    }

    const issuesAfterFailure = await getIssues();

    // Verify every original issue still exists with identical data.
    const originalIssuesPreserved = Array.from(
      originalIssueSnapshots.entries(),
    ).every(([id, snapshot]) => {
      const currentIssue = issuesAfterFailure.find((issue) => issue.id === id);

      return (
        currentIssue !== undefined && JSON.stringify(currentIssue) === snapshot
      );
    });

    const countPreserved = issuesAfterFailure.length === 500;

    const newIssueRolledBack = !issuesAfterFailure.some(
      (issue) => issue.apiPath === `${prefix}rollback`,
    );

    const passed =
      transactionFailed &&
      originalIssuesPreserved &&
      countPreserved &&
      newIssueRolledBack;

    console.log("\n--- ISSUE TRANSACTION ROLLBACK TEST ---");

    console.log({
      transactionFailed,
      originalIssuesPreserved,
      countPreserved,
      newIssueRolledBack,
      countBefore,
      seedCount,
      countBeforeFailure,
      countAfter: issuesAfterFailure.length,
      result: passed ? "PASS" : "FAIL",
    });

    if (!passed) {
      process.exitCode = 1;
    }
  } finally {
    if (postgres) {
      if (triggerCreated) {
        await postgres
          .query(`DROP TRIGGER IF EXISTS "${triggerName}" ON agent_issues`)
          .catch(() => {
            process.exitCode = 1;
            console.error("Failed to remove temporary test trigger.");
          });
      }

      if (functionCreated) {
        await postgres
          .query(`DROP FUNCTION IF EXISTS "${functionName}"()`)
          .catch(() => {
            process.exitCode = 1;
            console.error("Failed to remove temporary trigger function.");
          });
      }

      // Delete only records created by this test.
      await postgres
        .query(
          `DELETE FROM agent_issues
   WHERE record_json::jsonb ->> 'apiPath' LIKE $1`,
          [`${prefix}%`],
        )
        .catch(() => {
          process.exitCode = 1;
          console.error("Failed to clean up test issues.");
        });

      await postgres.end();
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
