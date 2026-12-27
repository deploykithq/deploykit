import { join } from "path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { readMigrationFiles } from "drizzle-orm/migrator";

import * as schema from "../../src/db/schema/index";

import type { DB } from "../../src/db/index";

/**
 * A real PostgreSQL, in process and in memory, built by the same migrations
 * production runs. Queries, constraints and cascades behave as they do in
 * production, and the suite needs no external service.
 */
const createTestDb = async (): Promise<{ db: DB; close: () => Promise<void> }> => {
  const client = new PGlite();
  const db = drizzle(client, { schema });
  const migrations = readMigrationFiles({
    migrationsFolder: join(import.meta.dirname, "../../src/db/migrations"),
  });
  // Not drizzle's own pglite migrator: it prepares each chunk, and several of
  // our files hold more than one statement per chunk. `exec`, like postgres-js,
  // accepts those.
  for (const { sql } of migrations) await client.exec(sql.join("\n"));
  // Same query API as the postgres-js driver; only the driver type differs.
  return { db: db as unknown as DB, close: () => client.close() };
};

export { createTestDb };
