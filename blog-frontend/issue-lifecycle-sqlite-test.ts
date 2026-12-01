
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
  const apiPath = `/api/lifecycle-test-${suffix}`;
  const investigationOld = `lifecycle-old-${suffix}`;
  const investigationNew = `lifecycle-new-${suffix}`;

  let postgres:
    | typeof import("./agent/runtime/postgres").postgres
    | undefined;

  let issueId: string | undefined;

  try {
    const database = await import("./agent/runtime/postgres");
    postgres = database.postgres;

    const {
      upsertIssue,
      updateIssueStatus,
      updateIssueStatusForInvestigation,
      resolveIssueForInvestigation,
      getIssueById,
    } = await import("./agent/issue-store");

    const first = await upsertIssue({
      apiPath,
      investigationId: investigationOld,
      rootCause: {
        likelyCause: "Test bottleneck",
        explanation: "Integration test",
        duration: 100,
        bottleneckDuration: 100,
        sourceLines: [],
      },
    });

    issueId = first.id;

    // The current investigation may start investigating.
    const started = await updateIssueStatusForInvestigation(
      investigationOld,
      "investigating",
    );

    if (started?.status !== "investigating") {
      throw new Error("Current investigation could not start.");
    }

    console.log("PASS: current investigation can start");

    // A newer investigation replaces the old one.
    const latest = await upsertIssue({
      apiPath,
      investigationId: investigationNew,
      rootCause: {
        likelyCause: "Test bottleneck",
        explanation: "Integration test",
        duration: 100,
        bottleneckDuration: 100,
        sourceLines: [],
      },
    });

    if (
      latest.id !== first.id ||
      latest.latestInvestigationId !== investigationNew
    ) {
      throw new Error("New investigation did not replace the old one.");
    }

    const staleUpdate = await updateIssueStatusForInvestigation(
      investigationOld,
      "resolved",
    );

    if (staleUpdate !== null) {
      throw new Error("Stale investigation unexpectedly updated the issue.");
    }

    console.log("PASS: stale investigation cannot update issue");

    // Start the latest investigation, then simulate a manual resolution.
    const currentStarted = await updateIssueStatusForInvestigation(
      investigationNew,
      "investigating",
    );

    if (currentStarted?.status !== "investigating") {
      throw new Error("Latest investigation could not start.");
    }

    await updateIssueStatus(first.id, "resolved");

    const accidentalReopen = await updateIssueStatusForInvestigation(
      investigationNew,
      "investigating",
    );

    const manuallyResolved = await getIssueById(first.id);

    if (
      accidentalReopen !== null ||
      manuallyResolved?.status !== "resolved"
    ) {
      throw new Error("Investigation unexpectedly reopened a resolved issue.");
    }

    console.log("PASS: investigation cannot reopen a resolved issue");

    // Recovery may resolve only a current issue still under investigation.
    await updateIssueStatus(first.id, "investigating");

    const resolved = await resolveIssueForInvestigation(
      first.id,
      investigationNew,
    );

    if (resolved?.status !== "resolved") {
      throw new Error("Current investigation could not resolve the issue.");
    }

    console.log("PASS: current investigation can resolve an investigating issue");

    const wrongInvestigation = await resolveIssueForInvestigation(
      first.id,
      investigationOld,
    );

    if (wrongInvestigation !== null) {
      throw new Error("Stale investigation unexpectedly resolved the issue.");
    }

    console.log("PASS: stale investigation cannot resolve the issue");

    console.log("\nAll 5 PostgreSQL lifecycle integration tests passed.");
  } finally {
    if (postgres) {
      if (issueId) {
        await postgres
          .query("DELETE FROM agent_issues WHERE id = $1", [issueId])
          .catch((error) => {
            console.error("TEST ISSUE CLEANUP FAILED:", {
              errorName:
                error instanceof Error ? error.name : "UnknownError",
            });
            process.exitCode = 1;
          });
      }

      await postgres.end();
    }
  }
}

main().catch((error) => {
  console.error("LIFECYCLE TEST FAILED:", {
    errorName: error instanceof Error ? error.name : "UnknownError",
    message: error instanceof Error ? error.message : "Unknown error",
  });
  process.exitCode = 1;
});
