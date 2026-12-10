import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";

import { loadConfig } from "./config.js";
import { createDatabase, runMigrations } from "./database.js";
import { seedSandbox } from "./seed.js";

const config = loadConfig(process.env);
const path = config.databasePath === ":memory:" ? ":memory:" : resolve(config.databasePath);
if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
const database = createDatabase(path);
try {
  await runMigrations(database.db);
  await seedSandbox(database.db, { email: config.email, password: config.password });
  console.log("LogiFlow sandbox seed verified. Credential values were not printed.");
} finally {
  database.close();
}
