
import { loadEnvConfig } from "@next/env";
import { Pool } from "@neondatabase/serverless";

loadEnvConfig(process.cwd());

async function main() {
  const connectionString = process.env.AGENT_TEST_DATABASE_URL;

  if (!connectionString) {
    throw new Error("AGENT_TEST_DATABASE_URL is not configured.");
  }

  const pool = new Pool({ connectionString });

  try {
    const result = await pool.query(`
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

    console.log("RESTRICTED ROLE VERIFICATION:");
    console.log(result.rows);

    if (
      result.rows.length !== 1 ||
      result.rows[0].rolcanlogin !== true ||
      result.rows[0].rolsuper !== false ||
      result.rows[0].rolcreatedb !== false ||
      result.rows[0].rolcreaterole !== false ||
      result.rows[0].rolinherit !== false ||
      result.rows[0].rolbypassrls !== false
    ) {
      throw new Error("Restricted role configuration verification failed.");
    }

    console.log("PASS: Restricted role configuration verified.");
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error("Verification failed:", error);
  process.exitCode = 1;
});
