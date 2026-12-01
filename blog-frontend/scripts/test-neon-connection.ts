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
    throw new Error("Test and production database hosts must differ.");
  }

  process.env.DATABASE_URL = testUrl;

  const postgresUrl = new URL("../agent/runtime/postgres.ts", import.meta.url);
const { postgres } = await import(postgresUrl.href);

  try {
    const result = await postgres.query(
      "SELECT 1 AS connection_test",
    );

    console.log("NEON CONNECTION RESULT:", result.rows);
  } finally {
    await postgres.end();
  }
}

main().catch((error) => {
  console.error("NEON CONNECTION TEST FAILED:", error.message);
  process.exitCode = 1;
});
