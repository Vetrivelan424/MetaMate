import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";

import { createApp } from "./app.js";
import { loadApiConfig } from "./config/env.js";
import { createDatabase } from "./database/client.js";
import { runMigrations } from "./database/migrate.js";
import { seedFictionalWorkspace } from "./database/seed.js";

const config = loadApiConfig(process.env);
const databasePath = config.databasePath === ":memory:" ? ":memory:" : resolve(config.databasePath);
if (databasePath !== ":memory:") {
  mkdirSync(dirname(databasePath), { recursive: true });
}
const database = createDatabase(databasePath);
await runMigrations(database.db);
await seedFictionalWorkspace(database.db);
const { app } = createApp(database.db);

const server = app.listen(config.port, () => {
  console.log(`MetaMate API listening on port ${String(config.port)}`);
});

const shutdown = (): void => {
  server.close(() => {
    database.close();
    process.exit(0);
  });
};

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
