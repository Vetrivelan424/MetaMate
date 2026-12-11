import { mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";

import { and, eq } from "drizzle-orm";
import { z } from "zod";

import { createDatabase } from "../src/database/client.js";
import { runMigrations } from "../src/database/migrate.js";
import { FICTIONAL_EMPLOYEE_ID, FICTIONAL_WORKSPACE_ID, seedFictionalWorkspace } from "../src/database/seed.js";
import { employees, users } from "../src/database/schema.js";
import { AuthService } from "../src/modules/auth/auth-service.js";

const credentials = z.object({
  METAMATE_EXPERT_EMAIL: z.email(),
  METAMATE_EXPERT_PASSWORD: z.string().min(12),
}).parse(process.env);
const email = credentials.METAMATE_EXPERT_EMAIL.trim().toLowerCase();
if (email !== "ava.patel@example.test") throw new Error("Expert email must match the fictional directory record");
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
  const existing = await database.db.select({ id: users.id }).from(users).where(eq(users.email, email)).get();
  let userId: string;
  if (existing) {
    const login = await auth.login({ workspaceId: FICTIONAL_WORKSPACE_ID, email,
      password: credentials.METAMATE_EXPERT_PASSWORD });
    if (login.principal.role !== "employee") throw new Error("Existing account is not an employee");
    userId = login.principal.userId;
    await auth.logout(login.token);
  } else {
    userId = await auth.provisionWorkspaceUser({
      workspaceId: FICTIONAL_WORKSPACE_ID, email,
      password: credentials.METAMATE_EXPERT_PASSWORD, displayName: "Ava Patel", role: "employee",
    });
  }
  const directory = await database.db.select().from(employees).where(and(
    eq(employees.id, FICTIONAL_EMPLOYEE_ID), eq(employees.workspaceId, FICTIONAL_WORKSPACE_ID),
  )).get();
  if (!directory || (directory.userId && directory.userId !== userId)) {
    throw new Error("Fictional expert directory record is missing or linked to another account");
  }
  await database.db.update(employees).set({ userId }).where(eq(employees.id, FICTIONAL_EMPLOYEE_ID)).run();
  console.log(`Demo expert account linked to ${FICTIONAL_EMPLOYEE_ID}; presence remains ${directory.presence}.`);
} finally {
  database.close();
}
