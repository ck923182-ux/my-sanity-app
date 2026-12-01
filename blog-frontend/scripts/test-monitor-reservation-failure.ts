
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { Pool } from "@neondatabase/serverless";
import nextEnv from "@next/env";

const { loadEnvConfig } = nextEnv;

let currentStage = "initialization";
let failureStage: string | undefined;

async function main() {
  loadEnvConfig(process.cwd());

  currentStage = "validate environment";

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

  let policyCreated = false;
  let functionCreated = false;
  let rlsEnabled = false;
  let rlsForced = false;

  let automaticInvestigationFailureObserved = false;

  const originalConsoleError = console.error;

  const suffix = randomUUID().replace(/-/g, "");
  const prefix = `monitor-issue-failure-${suffix}-`;

  const testPath = `/api/test-monitor-issue-failure-${suffix}`;
  const testUrl = `http://localhost${testPath}`;

  const policyName = `fail_issue_read_${suffix}`;
  const functionName = `fail_issue_read_function_${suffix}`;

  const testSecret = "phase-9-4-isolated-test-secret-123456789";

  const requestFingerprint = createHmac("sha256", testSecret)
    .update(["GET", testPath, "", ""].join(":"))
    .digest("hex");

  try {
    currentStage = "verify restricted role";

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
        "agent_rls_test is missing or does not have the expected restricted configuration.",
      );
    }

    // Generate a temporary password for this test run.
    currentStage = "configure restricted database connection";

    const temporaryPassword = randomBytes(32).toString("base64");
    const escapedPassword = temporaryPassword.replace(/'/g, "''");

    await adminPool.query(`
      ALTER ROLE agent_rls_test
      PASSWORD '${escapedPassword}'
    `);

    const restrictedUrl = new URL(testDatabaseUrl);
    restrictedUrl.username = "agent_rls_test";
    restrictedUrl.password = temporaryPassword;

    // The application stores must use the restricted role.
    // Set this before importing the PostgreSQL runtime.
    process.env.DATABASE_URL = restrictedUrl.toString();
    process.env.BETTER_AUTH_SECRET = testSecret;

    currentStage = "verify initial RLS state";

    const rlsState = await adminPool.query(`
      SELECT
        c.relrowsecurity AS rls_enabled,
        c.relforcerowsecurity AS rls_forced
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public'
        AND c.relname = 'agent_issues'
    `);

    if (rlsState.rows.length !== 1) {
      throw new Error("Could not find public.agent_issues.");
    }

    if (rlsState.rows[0].rls_enabled || rlsState.rows[0].rls_forced) {
      throw new Error(
        "agent_issues already has RLS enabled. Refusing to overwrite its existing security configuration.",
      );
    }

    currentStage = "import PostgreSQL runtime";

    const postgresUrl = new URL(
      "../agent/runtime/postgres.ts",
      import.meta.url,
    );

    const databaseModule = (await import(
      postgresUrl.href
    )) as typeof import("../agent/runtime/postgres");

    postgres = databaseModule.postgres;

    currentStage = "verify restricted database connection";

    const connectionResult = await postgres.query(`
      SELECT
        current_database() AS database_name,
        current_user AS connected_user
    `);

    if (connectionResult.rows[0]?.connected_user !== "agent_rls_test") {
      throw new Error(
        "Application PostgreSQL pool is not connected as agent_rls_test.",
      );
    }

    console.log("RESTRICTED APPLICATION CONNECTION:");
    console.log(connectionResult.rows);

    currentStage = "import request-log store";

    const storeUrl = new URL("../agent/store.ts", import.meta.url);

    const storeModule = (await import(
      storeUrl.href
    )) as typeof import("../agent/store");

    const { addRequestLog, getRequestLogs } = storeModule;

    currentStage = "import issue store";

    const issueStoreUrl = new URL(
      "../agent/issue-store.ts",
      import.meta.url,
    );

    const issueStoreModule = (await import(
      issueStoreUrl.href
    )) as typeof import("../agent/issue-store");

    const { upsertIssue, getIssues } = issueStoreModule;

    currentStage = "import investigation store";

    const investigationStoreUrl = new URL(
      "../agent/investigation-store.ts",
      import.meta.url,
    );

    const investigationStoreModule = (await import(
      investigationStoreUrl.href
    )) as typeof import("../agent/investigation-store");

    const { getInvestigations } = investigationStoreModule;

    currentStage = "import API monitor";

    const monitorUrl = new URL(
      "../agent/runtime/api-monitor.ts",
      import.meta.url,
    );

    const monitorModule = (await import(
      monitorUrl.href
    )) as typeof import("../agent/runtime/api-monitor");

    const { monitorApi } = monitorModule;

    // Seed the test issue before enabling RLS.
    currentStage = "seed isolated issue";

    await upsertIssue({
      apiPath: testPath,
      investigationId: `${prefix}seed-investigation`,
      priority: "medium",
      bottleneck: null,
      rootCause: null,
      recommendation: null,
    });

    currentStage = "read initial investigations";

    const initialInvestigations = await getInvestigations();

    const initialTestInvestigations = initialInvestigations.filter(
      (item) => item.apiPath === testPath,
    );

    // Create a function that deliberately raises an exception.
    // The function is called by the RLS SELECT policy.
    currentStage = "create RLS failure function";

    await adminPool.query(`
      CREATE FUNCTION public.${functionName}()
      RETURNS boolean
      LANGUAGE plpgsql
      AS $$
      BEGIN
        RAISE EXCEPTION 'EXPECTED ISSUE STORE READ FAILURE';
      END;
      $$;
    `);

    functionCreated = true;

    currentStage = "enable RLS";

    await adminPool.query(`
      ALTER TABLE public.agent_issues
      ENABLE ROW LEVEL SECURITY
    `);

    rlsEnabled = true;

    currentStage = "force RLS";

    await adminPool.query(`
      ALTER TABLE public.agent_issues
      FORCE ROW LEVEL SECURITY
    `);

    rlsForced = true;

    currentStage = "create RLS failure policy";

    await adminPool.query(`
      CREATE POLICY ${policyName}
      ON public.agent_issues
      FOR SELECT
      TO agent_rls_test
      USING (public.${functionName}())
    `);

    policyCreated = true;

    // Verify that the restricted application connection really fails.
    currentStage = "verify restricted issue-store read failure";

    let issueReadFailureVerified = false;

    try {
      await getIssues();
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : String(error);

      issueReadFailureVerified = message.includes(
        "EXPECTED ISSUE STORE READ FAILURE",
      );

      console.log("\nEXPECTED RESTRICTED ISSUE-STORE FAILURE:");
      console.dir(error, { depth: 10 });
    }

    if (!issueReadFailureVerified) {
      throw new Error(
        "Restricted issue-store read failure could not be verified. Monitoring test was not started.",
      );
    }

    // Seed three historical server-error logs.
    currentStage = "seed historical request logs";

    for (let i = 1; i <= 3; i++) {
      await addRequestLog({
        id: `${prefix}seed-log-${i}`,
        method: "GET",
        path: testPath,
        status: 500,
        duration: 50,
        timestamp: Date.now() - 4000 + i,
        requestFingerprint: `${prefix}fingerprint-${i}`,
        isDuplicate: false,
        duplicateCount: 0,
        operations: [],
      });
    }

    console.error = (...args: Parameters<typeof console.error>) => {
      if (
        typeof args[0] === "string" &&
        args[0].startsWith("AUTOMATIC INVESTIGATION FAILED")
      ) {
        automaticInvestigationFailureObserved = true;
      }

      originalConsoleError(...args);
    };

    let handlerExecutionCount = 0;

    currentStage = "execute monitored API request";

    const response = await monitorApi(
      new Request(testUrl, {
        method: "GET",
        headers: {
          "user-agent": "Neon-Issue-Failure-Test",
        },
      }),
      async () => {
        handlerExecutionCount++;

        return Response.json({
          success: true,
        });
      },
    );

    currentStage = "read monitored response";

    const responseBody = await response.json();

    currentStage = "wait for automatic-investigation failure";

    const deadline = Date.now() + 5000;

    while (
      !automaticInvestigationFailureObserved &&
      Date.now() < deadline
    ) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }

    currentStage = "read persisted request logs";

    const logs = await getRequestLogs();

    const matchingLogs = logs.filter((log) => log.path === testPath);

    currentStage = "read final investigations";

    const investigationRecordsAfter = await getInvestigations();

    const testInvestigationsAfter = investigationRecordsAfter.filter(
      (item) => item.apiPath === testPath,
    );

    const newInvestigationCount =
      testInvestigationsAfter.length - initialTestInvestigations.length;

    const passed =
      issueReadFailureVerified &&
      automaticInvestigationFailureObserved &&
      handlerExecutionCount === 1 &&
      response.status === 200 &&
      responseBody.success === true &&
      matchingLogs.length === 4 &&
      newInvestigationCount === 0;

    console.log("\n--- AUTOMATIC INVESTIGATION FAILURE TEST ---");

    console.log({
      issueReadFailureVerified,
      automaticInvestigationFailureObserved,
      handlerExecutionCount,
      responseStatus: response.status,
      responseBodySuccess: responseBody.success,
      persistedLogCount: matchingLogs.length,
      newInvestigationCount,
      result: passed ? "PASS" : "FAIL",
    });

    if (!passed) {
      process.exitCode = 1;
    }
  } catch (error: unknown) {
    failureStage = currentStage;
    throw error;
  } finally {
    console.error = originalConsoleError;

    // Restore table security using the administrative connection.
    if (rlsForced) {
      currentStage = "remove FORCE RLS";

      await adminPool
        .query(`
          ALTER TABLE public.agent_issues
          NO FORCE ROW LEVEL SECURITY
        `)
        .catch((error: unknown) => {
          console.error("FAILED TO REMOVE FORCE RLS:");
          console.dir(error, { depth: 10 });
          process.exitCode = 1;
        });
    }

    if (rlsEnabled) {
      currentStage = "disable RLS";

      await adminPool
        .query(`
          ALTER TABLE public.agent_issues
          DISABLE ROW LEVEL SECURITY
        `)
        .catch((error: unknown) => {
          console.error("FAILED TO DISABLE RLS:");
          console.dir(error, { depth: 10 });
          process.exitCode = 1;
        });
    }

    if (policyCreated) {
      currentStage = "drop temporary RLS policy";

      await adminPool
        .query(`
          DROP POLICY IF EXISTS ${policyName}
          ON public.agent_issues
        `)
        .catch((error: unknown) => {
          console.error("POLICY CLEANUP FAILED:");
          console.dir(error, { depth: 10 });
          process.exitCode = 1;
        });
    }

    if (functionCreated) {
      currentStage = "drop temporary PostgreSQL function";

      await adminPool
        .query(`
          DROP FUNCTION IF EXISTS public.${functionName}()
        `)
        .catch((error: unknown) => {
          console.error("FUNCTION CLEANUP FAILED:");
          console.dir(error, { depth: 10 });
          process.exitCode = 1;
        });
    }

    // Delete only this run's records through the administrative pool.
    try {
      currentStage = "delete test reservations";

      await adminPool.query(
        `
          DELETE FROM api_request_reservations
          WHERE fingerprint = $1
        `,
        [requestFingerprint],
      );

      currentStage = "delete test request logs";

      await adminPool.query(
        `
          DELETE FROM api_request_logs
          WHERE path = $1
        `,
        [testPath],
      );

      currentStage = "delete test issue";

      await adminPool.query(
        `
          DELETE FROM agent_issues
          WHERE record_json::jsonb ->> 'apiPath' = $1
        `,
        [testPath],
      );

      console.log("Test records cleaned successfully.");
    } catch (cleanupError: unknown) {
      console.error("\nTEST DATA CLEANUP FAILED:");
      console.error("Cleanup stage:", currentStage);
      console.dir(cleanupError, { depth: 10 });
      process.exitCode = 1;
    }

    currentStage = "close restricted PostgreSQL pool";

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

    currentStage = "close administrative PostgreSQL pool";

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
  console.error("\n--- TEST EXECUTION FAILURE ---");
  console.error("Failed stage:", failureStage ?? currentStage);

  if (error instanceof Error) {
    console.error("Error name:", error.name);
    console.error("Error message:", error.message);
    console.error("Error stack:", error.stack);
    console.error("Error cause:", error.cause);
  }

  console.dir(error, { depth: 10 });

  process.exitCode = 1;
});
