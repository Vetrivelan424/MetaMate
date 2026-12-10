import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";

import { createApp } from "./app.js";
import { loadConfig } from "./config.js";
import { createDatabase, runMigrations } from "./database.js";
import { seedSandbox } from "./seed.js";

const config = loadConfig(process.env);
const path = config.databasePath === ":memory:" ? ":memory:" : resolve(config.databasePath);
if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
const database = createDatabase(path);
await runMigrations(database.db);
await seedSandbox(database.db, { email: config.email, password: config.password });

const server = createApp(database.db, config.secureCookies).listen(config.port, () => {
  console.log(`LogiFlow sandbox listening on port ${String(config.port)}`);
});

const shutdown = (): void => {
  server.close(() => { database.close(); process.exit(0); });
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
