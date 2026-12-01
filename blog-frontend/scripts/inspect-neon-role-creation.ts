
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
        current_user AS current_user,
        current_database() AS database_name,
        r.rolcreaterole AS can_create_roles,
        r.rolsuper AS is_superuser,
        r.rolbypassrls AS bypasses_rls
      FROM pg_roles r
      WHERE r.rolname = current_user;
    `);

    console.log("\n--- TEST DATABASE ROLE CREATION CHECK ---");
    console.dir(result.rows, { depth: 5 });
  } finally {
    await postgres.end();
  }
}

main().catch((error: unknown) => {
  console.error("ROLE CREATION CHECK FAILED:");
  console.dir(error, { depth: 10 });
  process.exitCode = 1;
});
