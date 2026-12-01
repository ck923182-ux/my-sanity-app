
import Database from "better-sqlite3";
import { Pool } from "@neondatabase/serverless";
import { resolve } from "node:path";

const backupPath = resolve(
  "data/agent-monitoring.pre-postgres-migration.sqlite"
);

const expectedCounts = {
  user: 1,
  session: 4,
  account: 1,
  verification: 0,
  api_request_logs: 496,
  agent_issues: 1,
  agent_investigations: 4,
  agent_rate_limits: 4,
  api_request_reservations: 4,
  agent_history_migrations: 2,
};

const migrationOrder = [
  "user",
  "session",
  "account",
  "verification",
  "agent_investigations",
  "agent_issues",
  "agent_rate_limits",
  "api_request_logs",
  "api_request_reservations",
  "agent_history_migrations",
];

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 1,
});

const sqlite = new Database(backupPath, {
  readonly: true,
  fileMustExist: true,
});

let client;
let transactionStarted = false;

function quoteIdentifier(identifier) {
  return `"${identifier.replaceAll('"', '""')}"`;
}

try {
  // Verify the backup before reading any records.
  const integrity = sqlite.pragma("integrity_check", {
    simple: true,
  });

  if (integrity !== "ok") {
    throw new Error(`SQLite integrity check failed: ${integrity}`);
  }

  console.log("SQLite backup integrity: OK");

  // Verify source row counts.
  const sourceRows = {};

  for (const table of migrationOrder) {
    const rows = sqlite
      .prepare(`SELECT * FROM ${quoteIdentifier(table)}`)
      .all();

    sourceRows[table] = rows;

    if (rows.length !== expectedCounts[table]) {
      throw new Error(
        `Unexpected SQLite count for ${table}: ${rows.length}`
      );
    }
  }

  console.log("SQLite source counts verified.");

  client = await pool.connect();

  await client.query("BEGIN");
  transactionStarted = true;

  // Refuse to overwrite any existing PostgreSQL records.
  for (const table of migrationOrder) {
    const result = await client.query(
      `SELECT COUNT(*)::int AS count FROM public.${quoteIdentifier(table)}`
    );

    if (result.rows[0].count !== 0) {
      throw new Error(
        `Neon table ${table} is not empty. Migration cancelled.`
      );
    }
  }

  console.log("Neon destination tables are empty.");

  // Insert records in dependency-safe order.
  for (const table of migrationOrder) {
    const rows = sourceRows[table];

    if (rows.length === 0) {
      console.log(`${table}: 0 rows (skipped)`);
      continue;
    }

    const columns = sqlite
      .pragma(`table_info(${quoteIdentifier(table)})`)
      .map((column) => column.name);

    const columnSql = columns
      .map(quoteIdentifier)
      .join(", ");

    const placeholders = columns
      .map((_, index) => `$${index + 1}`)
      .join(", ");

    const insertSql = `
      INSERT INTO public.${quoteIdentifier(table)}
      (${columnSql})
      VALUES (${placeholders})
    `;

    const insert = client.query.bind(client);

    for (const row of rows) {
      const values = columns.map((column) => {
  const value = row[column];

  const booleanColumns = {
    user: ["emailVerified", "banned"],
    api_request_logs: ["is_duplicate"],
  };

  if (
    booleanColumns[table]?.includes(column) &&
    value !== null
  ) {
    return value === 1;
  }

  return value;
});

      await insert(insertSql, values);
    }

    console.log(`${table}: inserted ${rows.length} rows`);
  }

  // Verify every destination count before committing.
  for (const table of migrationOrder) {
    const result = await client.query(
      `SELECT COUNT(*)::int AS count FROM public.${quoteIdentifier(table)}`
    );

    const actual = result.rows[0].count;
    const expected = expectedCounts[table];

    if (actual !== expected) {
      throw new Error(
        `PostgreSQL verification failed for ${table}: expected ${expected}, got ${actual}`
      );
    }
  }

  await client.query("COMMIT");
  transactionStarted = false;

  console.log("\nMigration completed successfully.");
  console.log(
    "Total records migrated:",
    Object.values(expectedCounts).reduce(
      (total, count) => total + count,
      0
    )
  );
} catch (error) {
  if (client && transactionStarted) {
    await client.query("ROLLBACK").catch(() => {});
  }

  console.error("\nMigration failed:", error.message);
  console.error("PostgreSQL transaction rolled back.");
  process.exitCode = 1;
} finally {
  sqlite.close();

  if (client) {
    client.release();
  }

  await pool.end();
}
