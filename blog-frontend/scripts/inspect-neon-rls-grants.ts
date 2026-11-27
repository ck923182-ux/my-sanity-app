
import { loadEnvConfig } from "@next/env";

loadEnvConfig(process.cwd());

async function main() {
  const testUrl = process.env.AGENT_TEST_DATABASE_URL;
  const productionUrl = process.env.DATABASE_URL;

  if (!testUrl || !productionUrl) {
    throw new Error("Database environment variables are missing.");
  }

  if (new URL(testUrl).hostname === new URL(productionUrl).hostname) {
    throw new Error("Testing and production hosts must differ.");
  }

  process.env.DATABASE_URL = testUrl;

  const { postgres } = await import("../agent/runtime/postgres");

  try {
    const roles = await postgres.query(`
      SELECT
        rolname,
        rolsuper,
        rolbypassrls,
        rolcanlogin
      FROM pg_roles
      WHERE rolname IN (current_user, 'neondb_owner')
      ORDER BY rolname;
    `);

    const grants = await postgres.query(`
      SELECT
        grantee,
        privilege_type,
        table_name
      FROM information_schema.role_table_grants
      WHERE table_schema = 'public'
        AND table_name = 'agent_issues'
      ORDER BY grantee, privilege_type;
    `);

    const policies = await postgres.query(`
      SELECT
        policyname,
        permissive,
        roles,
        cmd,
        qual
      FROM pg_policies
      WHERE schemaname = 'public'
        AND tablename = 'agent_issues';
    `);

    console.log("\n--- DATABASE ROLES ---");
    console.dir(roles.rows, { depth: 5 });

    console.log("\n--- ISSUE TABLE GRANTS ---");
    console.dir(grants.rows, { depth: 5 });

    console.log("\n--- ISSUE TABLE POLICIES ---");
    console.dir(policies.rows, { depth: 5 });
  } finally {
    await postgres.end();
  }
}

main().catch((error: unknown) => {
  console.error("RLS GRANT DIAGNOSTIC FAILED:");
  console.dir(error, { depth: 10 });
  process.exitCode = 1;
});
