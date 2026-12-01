
import Database from "better-sqlite3";
import { Pool } from "@neondatabase/serverless";
import { resolve } from "node:path";

const backupPath = resolve(
  "data/agent-monitoring.pre-postgres-migration.sqlite"
);

const tables = [
  { name: "user", primaryKey: "id" },
  { name: "session", primaryKey: "id" },
  { name: "account", primaryKey: "id" },
  { name: "verification", primaryKey: "id" },
  { name: "agent_investigations", primaryKey: "id" },
  { name: "agent_issues", primaryKey: "id" },
  { name: "agent_rate_limits", primaryKey: "bucket_key" },
  { name: "api_request_logs", primaryKey: "id" },
  { name: "api_request_reservations", primaryKey: "request_id" },
  { name: "agent_history_migrations", primaryKey: "migration_id" },
];

const booleanColumns = {
  user: ["emailVerified", "banned"],
  api_request_logs: ["is_duplicate"],
};

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 1,
});

const sqlite = new Database(backupPath, {
  readonly: true,
  fileMustExist: true,
});

function quoteIdentifier(identifier) {
  return `"${identifier.replaceAll('"', '""')}"`;
}

function normalizeValue(value, table, column, sourceValue) {
  if (value === null || value === undefined) {
    return value ?? null;
  }

  if (booleanColumns[table]?.includes(column)) {
    if (typeof value === "boolean") return value;
    if (value === 0 || value === 1) return value === 1;
  }

  // SQLite INTEGER/BIGINT values may be returned by PostgreSQL as strings.
  if (
    typeof sourceValue === "number" &&
    typeof value === "string" &&
    /^-?\d+$/.test(value)
  ) {
    return Number(value);
  }

  // PostgreSQL TIMESTAMPTZ values are returned as JavaScript Dates.
  if (value instanceof Date) {
    return value.toISOString();
  }

  return value;
}

let totalCompared = 0;
let totalMismatches = 0;

try {
  const integrity = sqlite.pragma("integrity_check", {
    simple: true,
  });

  if (integrity !== "ok") {
    throw new Error(`SQLite integrity check failed: ${integrity}`);
  }

  const client = await pool.connect();

  try {
    console.log("SQLite backup integrity: OK");
    console.log("\nStarting record-by-record comparison...\n");

    for (const table of tables) {
      const tableName = quoteIdentifier(table.name);
      const primaryKey = quoteIdentifier(table.primaryKey);

      const sourceRows = sqlite
        .prepare(`SELECT * FROM ${tableName} ORDER BY ${primaryKey}`)
        .all();

      const targetResult = await client.query(
        `SELECT * FROM public.${tableName} ORDER BY ${primaryKey}`
      );

      const targetRows = targetResult.rows;

      let tableMismatches = 0;

      if (sourceRows.length !== targetRows.length) {
        console.log(
          `${table.name}: ROW COUNT MISMATCH — SQLite ${sourceRows.length}, Neon ${targetRows.length}`
        );
        totalMismatches++;
        continue;
      }

      const columns = sqlite
        .pragma(`table_info(${tableName})`)
        .map((column) => column.name);

      for (let rowIndex = 0; rowIndex < sourceRows.length; rowIndex++) {
        const source = sourceRows[rowIndex];
        const target = targetRows[rowIndex];

        for (const column of columns) {
          const sourceValue = source[column];
          const targetValue = normalizeValue(
            target[column],
            table.name,
            column,
            sourceValue
          );

          const sourceNormalized =
            booleanColumns[table.name]?.includes(column) &&
            sourceValue !== null
              ? sourceValue === 1
              : sourceValue;

          if (!Object.is(sourceNormalized, targetValue)) {
            tableMismatches++;
            totalMismatches++;

            if (tableMismatches <= 10) {
              console.log("DATA MISMATCH:", {
                table: table.name,
                primaryKey: source[table.primaryKey],
                column,
                sqlite: sourceValue,
                neon: target[column],
              });
            }
          }
        }

        totalCompared++;
      }

      if (tableMismatches === 0) {
        console.log(
          `${table.name}: PASS (${sourceRows.length} records)`
        );
      } else {
        console.log(
          `${table.name}: FAIL (${tableMismatches} mismatched values)`
        );
      }
    }

    console.log("\n========== PARITY SUMMARY ==========");
    console.log("Records compared:", totalCompared);
    console.log("Mismatched values:", totalMismatches);

    if (totalMismatches === 0) {
      console.log("RESULT: EXACT DATA PARITY VERIFIED");
    } else {
      console.log("RESULT: DATA PARITY NOT VERIFIED");
      process.exitCode = 1;
    }
  } finally {
    client.release();
  }
} catch (error) {
  console.error("\nParity verification failed:", error.message);
  process.exitCode = 1;
} finally {
  sqlite.close();
  await pool.end();
}
