import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";

import * as schema from "./schema.js";

export const createDatabase = (filename: string) => {
  const url = filename === ":memory:" ? "file::memory:" : pathToFileURL(resolve(filename)).href;
  const client = createClient({ url });
  const db = drizzle(client, { schema });

  return {
    db,
    close: (): void => {
      client.close();
    },
  };
};

export type Database = ReturnType<typeof createDatabase>["db"];
