
import { randomBytes } from "node:crypto";
import nextEnv from "@next/env";

const { loadEnvConfig } = nextEnv;
import { Pool } from "@neondatabase/serverless";

async function main() {
  loadEnvConfig(process.cwd());

  const testDatabaseUrl = process.env.AGENT_TEST_DATABASE_URL;
  const productionDatabaseUrl = process.env.DATABASE_URL;

  if (!testDatabaseUrl || !productionDatabaseUrl) {
    throw new Error(
      "Both AGENT_TEST_DATABASE_URL and DATABASE_URL must be configured.",
    );
  }

  const testHost = new URL(testDatabaseUrl).hostname;
  const productionHost = new URL(productionDatabaseUrl).hostname;

  if (testHost === productionHost) {
    throw new Error(
      "Safety check failed: test and production databases use the same host.",
    );
  }

  // Administrative connection: testing branch only.
  const adminPool = new Pool({
    connectionString: testDatabaseUrl,
    max: 2,
  });

  let postgres:
    | typeof import("../agent/runtime/postgres").postgres
    | undefined;

  let selectPermissionRevoked = false;

  try {
    // Verify the restricted role configuration.
    const roleResult = await adminPool.query(`
      SELECT
        rolcanlogin,
        rolsuper,
        rolcreatedb,
        rolcreaterole,
        rolinherit,
        rolbypassrls
      FROM pg_roles
      WHERE rolname = 'agent_rls_test'
    `);

    const role = roleResult.rows[0];

    if (
      !role ||
      role.rolcanlogin !== true ||
      role.rolsuper !== false ||
      role.rolcreatedb !== false ||
      role.rolcreaterole !== false ||
      role.rolinherit !== false ||
      role.rolbypassrls !== false
    ) {
      throw new Error(
        "agent_rls_test is missing or has an unexpected configuration.",
      );
    }

    // Rotate the restricted role password for this test run.
    const temporaryPassword = randomBytes(32).toString("base64");
    const escapedPassword = temporaryPassword.replace(/'/g, "''");

    await adminPool.query(`
      ALTER ROLE agent_rls_test
      PASSWORD '${escapedPassword}'
    `);

    const restrictedUrl = new URL(testDatabaseUrl);
    restrictedUrl.username = "agent_rls_test";
    restrictedUrl.password = temporaryPassword;

    // Configure application PostgreSQL before importing its runtime.
    process.env.DATABASE_URL = restrictedUrl.toString();

   const postgresUrl = new URL(
  "../agent/runtime/postgres.ts",
  import.meta.url,
);

const databaseModule = await import(postgresUrl.href);
const databasePostgres = databaseModule.postgres;

postgres = databasePostgres;

    // Confirm the application pool uses the restricted testing role.
    const connectionResult = await databasePostgres.query(`
      SELECT
        current_database() AS database_name,
        current_user AS connected_user
    `);

    if (connectionResult.rows[0]?.connected_user !== "agent_rls_test") {
      throw new Error(
        "Application pool is not connected as agent_rls_test.",
      );
    }

    console.log("RESTRICTED APPLICATION CONNECTION:");
    console.log(connectionResult.rows);

    // Verify the restricted role initially has SELECT permission.
    const permissionResult = await adminPool.query(`
      SELECT has_table_privilege(
        'agent_rls_test',
        'public.api_request_logs',
        'SELECT'
      ) AS has_select
    `);

    if (permissionResult.rows[0]?.has_select !== true) {
      throw new Error(
        "agent_rls_test does not initially have SELECT permission on api_request_logs.",
      );
    }

    const { getRequestLogs, getRequestLogCount } =
      await import("../agent/store");

    // Temporarily revoke SELECT permission.
    await adminPool.query(`
      REVOKE SELECT ON TABLE public.api_request_logs
      FROM agent_rls_test
    `);

    selectPermissionRevoked = true;

    const revokedPermissionResult = await adminPool.query(`
      SELECT has_table_privilege(
        'agent_rls_test',
        'public.api_request_logs',
        'SELECT'
      ) AS has_select
    `);

    if (revokedPermissionResult.rows[0]?.has_select !== false) {
      throw new Error(
        "SELECT permission was not successfully revoked.",
      );
    }

    // Test getRequestLogs error propagation.
    let getRequestLogsFailureVerified = false;
    let getRequestLogsErrorCode: string | undefined;

    try {
      await getRequestLogs();
    } catch (error: unknown) {
      getRequestLogsErrorCode =
        typeof error === "object" &&
        error !== null &&
        "code" in error
          ? String(error.code)
          : undefined;

      getRequestLogsFailureVerified =
        getRequestLogsErrorCode === "42501";

      console.log("\nEXPECTED getRequestLogs FAILURE:");
      console.log({
        errorCode: getRequestLogsErrorCode,
        message:
          error instanceof Error ? error.message : String(error),
      });
    }

    // Test getRequestLogCount error propagation independently.
    let getRequestLogCountFailureVerified = false;
    let getRequestLogCountErrorCode: string | undefined;

    try {
      await getRequestLogCount();
    } catch (error: unknown) {
      getRequestLogCountErrorCode =
        typeof error === "object" &&
        error !== null &&
        "code" in error
          ? String(error.code)
          : undefined;

      getRequestLogCountFailureVerified =
        getRequestLogCountErrorCode === "42501";

      console.log("\nEXPECTED getRequestLogCount FAILURE:");
      console.log({
        errorCode: getRequestLogCountErrorCode,
        message:
          error instanceof Error ? error.message : String(error),
      });
    }

    const passed =
      getRequestLogsFailureVerified &&
      getRequestLogCountFailureVerified;

    console.log("\n--- NEON REQUEST-LOG READ-FAILURE TEST ---");

    console.log({
      restrictedRoleVerified: true,
      selectPermissionRevoked: true,
      getRequestLogsFailureVerified,
      getRequestLogsErrorCode,
      getRequestLogCountFailureVerified,
      getRequestLogCountErrorCode,
      result: passed ? "PASS" : "FAIL",
    });

    if (!passed) {
      process.exitCode = 1;
    }
  } finally {
    // Always restore the original table permission.
    if (selectPermissionRevoked) {
      try {
        await adminPool.query(`
          GRANT SELECT ON TABLE public.api_request_logs
          TO agent_rls_test
        `);

        const restoredPermission = await adminPool.query(`
          SELECT has_table_privilege(
            'agent_rls_test',
            'public.api_request_logs',
            'SELECT'
          ) AS has_select
        `);

        if (restoredPermission.rows[0]?.has_select !== true) {
          throw new Error(
            "SELECT permission was not successfully restored.",
          );
        }

        console.log("Request-log SELECT permission restored.");
      } catch (error: unknown) {
        console.error("FAILED TO RESTORE REQUEST-LOG SELECT PERMISSION:");
        console.dir(error, { depth: 10 });
        process.exitCode = 1;
      }
    }

    if (postgres) {
      try {
        await postgres.end();
        console.log("Restricted PostgreSQL pool closed.");
      } catch (error: unknown) {
        console.error("RESTRICTED POOL CLOSE FAILED:");
        console.dir(error, { depth: 10 });
        process.exitCode = 1;
      }
    }

    try {
      await adminPool.end();
      console.log("Administrative PostgreSQL pool closed.");
    } catch (error: unknown) {
      console.error("ADMINISTRATIVE POOL CLOSE FAILED:");
      console.dir(error, { depth: 10 });
      process.exitCode = 1;
    }
  }
}

main().catch((error: unknown) => {
  console.error("\nTEST EXECUTION FAILED:");

  if (error instanceof Error) {
    console.error("Error name:", error.name);
    console.error("Error message:", error.message);
    console.error("Error stack:", error.stack);
  }

  console.dir(error, { depth: 10 });

  process.exitCode = 1;
});
