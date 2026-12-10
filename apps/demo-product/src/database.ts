import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";

import * as schema from "./schema.js";

export const createDatabase = (filename: string) => {
  const url = filename === ":memory:" ? "file::memory:" : pathToFileURL(resolve(filename)).href;
  const client = createClient({ url });
  return { db: drizzle(client, { schema }), close: (): void => { client.close(); } };
};

export type Database = ReturnType<typeof createDatabase>["db"];

const migrationsFolder = fileURLToPath(new URL("../drizzle", import.meta.url));
export const runMigrations = (db: Database): Promise<void> => migrate(db, { migrationsFolder });
