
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
    const result = await postgres.query(`
      SELECT
        current_user AS database_user,
        r.rolsuper AS is_superuser,
        r.rolbypassrls AS bypasses_rls,
        pg_get_userbyid(c.relowner) AS table_owner,
        c.relrowsecurity AS rls_enabled,
        c.relforcerowsecurity AS rls_forced
      FROM pg_roles r
      CROSS JOIN pg_class c
      WHERE r.rolname = current_user
        AND c.oid = 'public.agent_issues'::regclass;
    `);

    console.log("\n--- NEON RLS ROLE DIAGNOSTICS ---");
    console.dir(result.rows, { depth: 5 });
  } finally {
    await postgres.end();
  }
}

main().catch((error: unknown) => {
  console.error("RLS DIAGNOSTIC FAILED:");
  console.dir(error, { depth: 10 });
  process.exitCode = 1;
});
