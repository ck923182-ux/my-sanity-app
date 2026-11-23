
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
  const prefix = `rollback-test-${suffix}-`;
  const cleanupFunction = `fail_cleanup_${suffix}`;
  const updateFunction = `fail_update_${suffix}`;
  const cleanupTrigger = `fail_cleanup_trigger_${suffix}`;
  const updateTrigger = `fail_update_trigger_${suffix}`;

  let postgres:
    | typeof import("../agent/runtime/postgres").postgres
    | undefined;

  let cleanupTriggerCreated = false;
  let updateTriggerCreated = false;
  let cleanupFunctionCreated = false;
  let updateFunctionCreated = false;

  try {
    const database = await import("../agent/runtime/postgres");
    postgres = database.postgres;

    const {
      addInvestigation,
      getInvestigations,
      getInvestigationById,
      updateInvestigation,
    } = await import("../agent/investigation-store");

    const countResult = await postgres.query<{
      total: string;
      minimum_created_at: string | null;
    }>(`
      SELECT
        COUNT(*)::text AS total,
        MIN(created_at)::text AS minimum_created_at
      FROM agent_investigations
    `);

    const countBefore = Number(countResult.rows[0]?.total ?? 0);

    if (countBefore >= 100) {
      throw new Error(
        "Testing database already contains 100 or more investigations. " +
          "Cannot safely run this retention rollback test.",
      );
    }

    const seedCount = 100 - countBefore;

    const minimumCreatedAt = Number(
      countResult.rows[0]?.minimum_created_at ?? 1000,
    );

    const firstCreatedAt = minimumCreatedAt - seedCount - 100;

    const originalRecords = await getInvestigations();
    const originalIds = new Set(
      originalRecords.map((item) => item.id),
    );

    // Seed only enough records to reach the retention limit.
    // Their timestamps are older than existing records.
    for (let i = 1; i <= seedCount; i++) {
      await addInvestigation({
        id: `${prefix}seed-${i}`,
        apiPath: `/api/test-seed-${i}`,
        createdAt: firstCreatedAt + i,
        status: "processing",
        taskId: `${prefix}task-${i}`,
      });
    }

    const countAfterSeeding = (await getInvestigations()).length;

    if (countAfterSeeding !== 100) {
      throw new Error(
        `Expected 100 investigations after seeding; found ${countAfterSeeding}.`,
      );
    }

    const seedId = `${prefix}seed-${seedCount}`;
    const newInvestigationId = `${prefix}investigation-101`;

    // Create a PostgreSQL trigger that forces retention cleanup to fail.
    await postgres.query(`
      CREATE FUNCTION ${cleanupFunction}()
      RETURNS trigger
      LANGUAGE plpgsql
      AS $$
      BEGIN
        RAISE EXCEPTION 'EXPECTED INVESTIGATION CLEANUP FAILURE';
      END;
      $$;
    `);
    cleanupFunctionCreated = true;

    await postgres.query(`
      CREATE TRIGGER ${cleanupTrigger}
      BEFORE DELETE ON agent_investigations
      FOR EACH ROW
      EXECUTE FUNCTION ${cleanupFunction}();
    `);
    cleanupTriggerCreated = true;

    let creationTransactionFailed = false;

    try {
      await addInvestigation({
        id: newInvestigationId,
        apiPath: "/api/test-rollback",
        createdAt: firstCreatedAt + seedCount + 1,
        status: "processing",
        taskId: `${prefix}task-101`,
      });
    } catch (error) {
      creationTransactionFailed = true;

      console.log("EXPECTED INVESTIGATION CREATION FAILURE:", {
        errorName:
          error instanceof Error ? error.name : "UnknownError",
      });
    }

    const investigationsAfterCreationFailure =
      await getInvestigations();

    const currentIds = new Set(
      investigationsAfterCreationFailure.map((item) => item.id),
    );

    const originalInvestigationsPreserved = [...originalIds].every(
      (id) => currentIds.has(id),
    );

    const seedInvestigationsPreserved =
      investigationsAfterCreationFailure.filter((item) =>
        item.id.startsWith(`${prefix}seed-`),
      ).length === seedCount;

    const newInvestigationRolledBack =
      !currentIds.has(newInvestigationId);

    // Remove the cleanup trigger before testing update rollback.
    await postgres.query(
      `DROP TRIGGER ${cleanupTrigger} ON agent_investigations`,
    );
    cleanupTriggerCreated = false;

    await postgres.query(`
      CREATE FUNCTION ${updateFunction}()
      RETURNS trigger
      LANGUAGE plpgsql
      AS $$
      BEGIN
        RAISE EXCEPTION 'EXPECTED INVESTIGATION UPDATE FAILURE';
      END;
      $$;
    `);
    updateFunctionCreated = true;

    await postgres.query(`
      CREATE TRIGGER ${updateTrigger}
      BEFORE UPDATE ON agent_investigations
      FOR EACH ROW
      WHEN (OLD.id = '${seedId}')
      EXECUTE FUNCTION ${updateFunction}();
    `);
    updateTriggerCreated = true;

    const originalInvestigation =
      await getInvestigationById(seedId);

    let updateTransactionFailed = false;

    try {
      await updateInvestigation(seedId, {
        status: "completed",
        error: "This update must be rolled back.",
      });
    } catch (error) {
      updateTransactionFailed = true;

      console.log("EXPECTED INVESTIGATION UPDATE FAILURE:", {
        errorName:
          error instanceof Error ? error.name : "UnknownError",
      });
    }

    const investigationAfterUpdateFailure =
      await getInvestigationById(seedId);

    const originalInvestigationPreserved =
      JSON.stringify(investigationAfterUpdateFailure) ===
      JSON.stringify(originalInvestigation);

    const passed =
      creationTransactionFailed &&
      originalInvestigationsPreserved &&
      seedInvestigationsPreserved &&
      newInvestigationRolledBack &&
      updateTransactionFailed &&
      originalInvestigationPreserved;

    console.log("\n--- INVESTIGATION TRANSACTION ROLLBACK TEST ---");

    console.log({
      creationTransactionFailed,
      originalInvestigationsPreserved,
      seedInvestigationsPreserved,
      newInvestigationRolledBack,
      updateTransactionFailed,
      originalInvestigationPreserved,
      countBefore,
      countAfterSeeding,
      countAfterCreationFailure:
        investigationsAfterCreationFailure.length,
      result: passed ? "PASS" : "FAIL",
    });

    if (!passed) {
      process.exitCode = 1;
    }
  } finally {
    if (postgres) {
      // Remove test triggers before deleting test records.
      if (cleanupTriggerCreated) {
        await postgres
          .query(
            `DROP TRIGGER IF EXISTS ${cleanupTrigger} ON agent_investigations`,
          )
          .catch(() => {});
      }

      if (updateTriggerCreated) {
        await postgres
          .query(
            `DROP TRIGGER IF EXISTS ${updateTrigger} ON agent_investigations`,
          )
          .catch(() => {});
      }

      if (cleanupFunctionCreated) {
        await postgres
          .query(`DROP FUNCTION IF EXISTS ${cleanupFunction}()`)
          .catch(() => {});
      }

      if (updateFunctionCreated) {
        await postgres
          .query(`DROP FUNCTION IF EXISTS ${updateFunction}()`)
          .catch(() => {});
      }

      await postgres
        .query(
          `DELETE FROM agent_investigations WHERE id LIKE $1`,
          [`${prefix}%`],
        )
        .catch((error) => {
          console.error("TEST DATA CLEANUP FAILED:", {
            errorName:
              error instanceof Error ? error.name : "UnknownError",
          });
          process.exitCode = 1;
        });

      await postgres.end();
    }
  }
}

main().catch((error) => {
  console.error("TEST EXECUTION FAILED:", {
    errorName:
      error instanceof Error ? error.name : "UnknownError",
    message:
      error instanceof Error ? error.message : "Unknown error",
  });
  process.exitCode = 1;
});
