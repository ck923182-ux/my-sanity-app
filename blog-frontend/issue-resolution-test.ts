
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

  const suffix = randomUUID().replace(/-/g, "");
  const currentPath = `/api/test-resolution-${suffix}`;
  const stalePath = `/api/test-stale-resolution-${suffix}`;

  let postgres:
    | typeof import("./agent/runtime/postgres").postgres
    | undefined;

  try {
    const database = await import("./agent/runtime/postgres");
    postgres = database.postgres;

    const {
      resolveIssueForInvestigation,
      upsertIssue,
      getIssueById,
      updateIssueStatusForInvestigation,
    } = await import("./agent/issue-store");

    const currentInvestigation = `investigation-current-${suffix}`;
    const oldInvestigation = `investigation-old-${suffix}`;
    const newInvestigation = `investigation-new-${suffix}`;

    const issue = await upsertIssue({
      apiPath: currentPath,
      investigationId: currentInvestigation,
      bottleneck: {
        name: "Database query",
        duration: 2500,
        percentage: 80,
      },
    });

    await updateIssueStatusForInvestigation(
      currentInvestigation,
      "investigating",
    );

    const resolved = await resolveIssueForInvestigation(
      issue.id,
      currentInvestigation,
    );

    assert.equal(resolved?.status, "resolved");
    console.log("PASS: current investigation can resolve its issue");

    const staleIssue = await upsertIssue({
      apiPath: stalePath,
      investigationId: oldInvestigation,
      bottleneck: {
        name: "Slow query",
        duration: 3000,
        percentage: 75,
      },
    });

    await updateIssueStatusForInvestigation(
      oldInvestigation,
      "investigating",
    );

    // A newer investigation becomes the owner of the issue.
    await upsertIssue({
      apiPath: stalePath,
      investigationId: newInvestigation,
      bottleneck: {
        name: "Slow query",
        duration: 3000,
        percentage: 75,
      },
    });

    await updateIssueStatusForInvestigation(
      newInvestigation,
      "investigating",
    );

    const staleResolution = await resolveIssueForInvestigation(
      staleIssue.id,
      oldInvestigation,
    );

    assert.equal(staleResolution, null);

    const current = await getIssueById(staleIssue.id);

    assert.equal(
      current?.latestInvestigationId,
      newInvestigation,
    );
    assert.equal(current?.status, "investigating");

    console.log(
      "PASS: older investigation cannot resolve a newer issue",
    );

    const latestResolution = await resolveIssueForInvestigation(
      staleIssue.id,
      newInvestigation,
    );

    assert.equal(latestResolution?.status, "resolved");

    const repeatedResolution = await resolveIssueForInvestigation(
      staleIssue.id,
      newInvestigation,
    );

    assert.equal(repeatedResolution, null);

    console.log(
      "PASS: already-resolved issue cannot be resolved again",
    );

    const missingIssue = await resolveIssueForInvestigation(
      "missing-issue-id",
      currentInvestigation,
    );

    assert.equal(missingIssue, null);

    console.log("PASS: missing issue is rejected");

    console.log("\nAll 4 issue-resolution tests passed.");
  } finally {
    if (postgres) {
      await postgres
        .query(
          "DELETE FROM agent_issues WHERE api_path = $1 OR api_path = $2",
          [currentPath, stalePath],
        )
        .catch((error) => {
          console.error("Test-record cleanup failed:", error);
        });

      await postgres.end();
    }
  }
}

main().catch((error) => {
  console.error("Issue-resolution test failed:", error);
  process.exitCode = 1;
});
