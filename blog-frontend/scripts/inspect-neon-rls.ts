
import nextEnv from "@next/env";

const { loadEnvConfig } = nextEnv;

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

  // Use only the isolated testing database.
  process.env.DATABASE_URL = testUrl;

  const { postgres } = await import("../agent/runtime/postgres");

  try {
    const connectionResult = await postgres.query(`
      SELECT
        current_database() AS database_name,
        current_user AS connected_user
    `);

    console.log("\n--- TEST DATABASE CONNECTION ---");
    console.dir(connectionResult.rows, { depth: 5 });

    const roleResult = await postgres.query(`
      SELECT
        rolname,
        rolcanlogin,
        rolsuper,
        rolcreatedb,
        rolcreaterole,
        rolinherit,
        rolbypassrls
      FROM pg_roles
      WHERE rolname = 'agent_rls_test'
    `);

    console.log("\n--- RESTRICTED ROLE ---");
    console.dir(roleResult.rows, { depth: 5 });

    const membershipResult = await postgres.query(`
      SELECT
        granted.rolname AS granted_role
      FROM pg_auth_members m
      JOIN pg_roles granted ON granted.oid = m.roleid
      JOIN pg_roles member ON member.oid = m.member
      WHERE member.rolname = 'agent_rls_test'
    `);

    console.log("\n--- ROLE MEMBERSHIPS ---");
    console.dir(membershipResult.rows, { depth: 5 });

    const ownershipResult = await postgres.query(`
      SELECT
        n.nspname AS schema_name,
        c.relname AS object_name,
        c.relkind AS object_type
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      JOIN pg_roles r ON r.oid = c.relowner
      WHERE r.rolname = 'agent_rls_test'
    `);

    console.log("\n--- OWNED DATABASE OBJECTS ---");
    console.dir(ownershipResult.rows, { depth: 5 });

    const rlsResult = await postgres.query(`
      SELECT
        pg_get_userbyid(c.relowner) AS table_owner,
        c.relrowsecurity AS rls_enabled,
        c.relforcerowsecurity AS rls_forced
      FROM pg_class c
      WHERE c.oid = 'public.agent_issues'::regclass
    `);

    console.log("\n--- AGENT ISSUES RLS STATE ---");
    console.dir(rlsResult.rows, { depth: 5 });
  } finally {
    await postgres.end();
  }
}

main().catch((error: unknown) => {
  console.error("\nRLS DIAGNOSTIC FAILED:");
  console.dir(error, { depth: 10 });
  process.exitCode = 1;
});
