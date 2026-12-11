import { mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";

import { z } from "zod";

import { createDatabase } from "../src/database/client.js";
import { runMigrations } from "../src/database/migrate.js";
import { FICTIONAL_WORKSPACE_ID, seedFictionalWorkspace } from "../src/database/seed.js";
import { AuthService } from "../src/modules/auth/auth-service.js";

const credentials = z.object({
  METAMATE_ADMIN_EMAIL: z.email(),
  METAMATE_ADMIN_PASSWORD: z.string().min(12),
}).parse(process.env);
const databaseUrl = z.string().startsWith("file:").default("file:./data/metamate.db")
  .parse(process.env.DATABASE_URL);
const filename = databaseUrl.slice("file:".length);
const databasePath = filename === ":memory:" ? ":memory:" : resolve(filename);
if (databasePath !== ":memory:") await mkdir(dirname(databasePath), { recursive: true });
const database = createDatabase(databasePath);
try {
  await runMigrations(database.db);
  await seedFictionalWorkspace(database.db);
  const auth = new AuthService(database.db);
  try {
    const existing = await auth.login({
      workspaceId: FICTIONAL_WORKSPACE_ID,
      email: credentials.METAMATE_ADMIN_EMAIL,
      password: credentials.METAMATE_ADMIN_PASSWORD,
    });
    if (existing.principal.role !== "admin") throw new Error("Existing account is not an administrator");
    await auth.logout(existing.token);
    console.log(`Demo administrator already provisioned for workspace ${FICTIONAL_WORKSPACE_ID}.`);
  } catch (error) {
    if (error instanceof Error && error.message === "Existing account is not an administrator") throw error;
    await auth.provisionWorkspaceUser({
      workspaceId: FICTIONAL_WORKSPACE_ID,
      email: credentials.METAMATE_ADMIN_EMAIL,
      password: credentials.METAMATE_ADMIN_PASSWORD,
      displayName: "Demo Administrator", role: "admin",
    });
    console.log(`Demo administrator provisioned for workspace ${FICTIONAL_WORKSPACE_ID}.`);
  }
} finally {
  database.close();
}
