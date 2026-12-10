import { fileURLToPath } from "node:url";

import { migrate } from "drizzle-orm/libsql/migrator";

import type { Database } from "./client.js";

const defaultMigrationsFolder = fileURLToPath(new URL("../../drizzle", import.meta.url));

export const runMigrations = (
  db: Database,
  migrationsFolder = defaultMigrationsFolder,
): Promise<void> => migrate(db, { migrationsFolder });
