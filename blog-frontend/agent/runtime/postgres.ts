
import "server-only";

import { Pool } from "@neondatabase/serverless";

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error("DATABASE_URL is required to connect to PostgreSQL.");
}

const globalForPostgres = globalThis as typeof globalThis & {
  __postgresPool?: Pool;
};

function createPostgresPool(): Pool {
  return new Pool({
    connectionString,
    max: 5,
    idleTimeoutMillis: 20_000,
    connectionTimeoutMillis: 10_000,
  });
}

export const postgres =
  globalForPostgres.__postgresPool ??
  (globalForPostgres.__postgresPool = createPostgresPool());
