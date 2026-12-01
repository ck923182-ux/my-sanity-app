
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { loadEnvConfig } from "@next/env";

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

  const prefix = `recovery-${randomUUID()}-`;

  let postgres:
    | typeof import("./agent/runtime/postgres").postgres
    | undefined;

  try {
    const postgresModule = await import("./agent/runtime/postgres");
    postgres = postgresModule.postgres;

    const {
      upsertIssue,
      updateIssueStatusForInvestigation,
      getIssueById,
    } = await import("./agent/issue-store");

    const { addInvestigation } =
      await import("./agent/investigation-store");

    const { addRequestLog } = await import("./agent/store");

    const { checkApiRecovery } =
      await import("./agent/recovery-service");

    async function setup(
      investigationId: string,
      status: "processing" | "completed" | "failed" = "completed",
    ) {
      const apiPath = `/api/recovery-lifecycle-test-${prefix}`;
      const startedAt = Date.now() - 100;

      await addInvestigation({
        id: investigationId,
        apiPath,
        createdAt: startedAt,
        status,
      });

      const issue = await upsertIssue({
        apiPath,
        investigationId,
        rootCause: {
          likelyCause: "Recovery lifecycle test",
          explanation: "Test fixture",
          duration: 100,
          bottleneckDuration: 100,
          sourceLines: [],
        },
      });

      const investigating = await updateIssueStatusForInvestigation(
        investigationId,
        "investigating",
      );

      assert.equal(investigating?.status, "investigating");

      return { apiPath, issue, startedAt };
    }

    async function addThreeRequests(
      apiPath: string,
      startedAt: number,
      statuses: number[] = [200, 200, 204],
    ) {
      for (const [index, status] of statuses.entries()) {
        await addRequestLog({
          id: `${prefix}log-${index}-${randomUUID()}`,
          method: "GET",
          path: apiPath,
          status,
          duration: 100 + index * 50,
          timestamp: startedAt + 10 + index,
          isDuplicate: false,
          duplicateCount: 0,
        });
      }
    }

    // 1. Completed investigation + three healthy requests resolves issue.
    {
      const { apiPath, issue, startedAt } = await setup(
        `${prefix}success`,
      );

      await addThreeRequests(apiPath, startedAt);
      await checkApiRecovery(apiPath);

      assert.equal(
        (await getIssueById(issue.id))?.status,
        "resolved",
      );

      console.log("PASS: healthy requests resolve the current issue");
    }

    // 2. A 4xx response prevents automatic recovery.
    {
      const { apiPath, issue, startedAt } = await setup(
        `${prefix}4xx`,
      );

      await addThreeRequests(apiPath, startedAt, [200, 404, 200]);
      await checkApiRecovery(apiPath);

      assert.equal(
        (await getIssueById(issue.id))?.status,
        "investigating",
      );

      console.log("PASS: non-2xx response prevents recovery");
    }

    // 3. A processing investigation cannot trigger recovery.
    {
      const { apiPath, issue, startedAt } = await setup(
        `${prefix}processing`,
        "processing",
      );

      await addThreeRequests(apiPath, startedAt);
      await checkApiRecovery(apiPath);

      assert.equal(
        (await getIssueById(issue.id))?.status,
        "investigating",
      );

      console.log(
        "PASS: incomplete investigation cannot resolve an issue",
      );
    }

    // 4. An old investigation cannot resolve an issue after a newer one starts.
    {
      const { apiPath, issue, startedAt } = await setup(
        `${prefix}old`,
      );

      const newerInvestigationId = `${prefix}new`;

      await addInvestigation({
        id: newerInvestigationId,
        apiPath,
        createdAt: Date.now(),
        status: "completed",
      });

      const updated = await upsertIssue({
        apiPath,
        investigationId: newerInvestigationId,
        rootCause: {
          likelyCause: "Recovery lifecycle test",
          explanation: "Newer investigation fixture",
          duration: 100,
          bottleneckDuration: 100,
          sourceLines: [],
        },
      });

      assert.equal(updated.id, issue.id);
      assert.equal(
        updated.latestInvestigationId,
        newerInvestigationId,
      );

      // The issue is now open under the newer investigation.
      await addThreeRequests(apiPath, startedAt);
      await checkApiRecovery(apiPath);

      assert.equal(
        (await getIssueById(issue.id))?.status,
        "open",
      );

      console.log(
        "PASS: stale investigation cannot resolve the newer issue",
      );
    }

    console.log("\nAll 4 recovery lifecycle tests passed.");
  } finally {
    if (postgres) {
      // Remove only records created by this test.
      await postgres
        .query(
          "DELETE FROM api_request_logs WHERE id LIKE $1",
          [`${prefix}%`],
        )
        .catch(() => {
          process.exitCode = 1;
          console.error("Request-log test cleanup failed.");
        });

      await postgres
        .query(
          "DELETE FROM agent_issues WHERE api_path LIKE $1",
          [`%${prefix}%`],
        )
        .catch(() => {
          process.exitCode = 1;
          console.error("Issue test cleanup failed.");
        });

      await postgres
        .query(
          "DELETE FROM agent_investigations WHERE id LIKE $1",
          [`${prefix}%`],
        )
        .catch(() => {
          process.exitCode = 1;
          console.error("Investigation test cleanup failed.");
        });

      await postgres.end();
    }
  }
}

main().catch((error) => {
  console.error("RECOVERY LIFECYCLE TEST FAILED:", {
    errorName:
      error instanceof Error ? error.name : "UnknownError",
    message:
      error instanceof Error ? error.message : "Unknown error",
  });

  process.exitCode = 1;
});
