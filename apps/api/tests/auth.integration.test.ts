import { eq } from "drizzle-orm";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createApp } from "../src/app.js";
import { loadApiConfig } from "../src/config/env.js";
import { createDatabase } from "../src/database/client.js";
import { runMigrations } from "../src/database/migrate.js";
import {
  FICTIONAL_EMPLOYEE_ID,
  FICTIONAL_WORKSPACE_ID,
  seedFictionalWorkspace,
} from "../src/database/seed.js";
import { employees, workspaces } from "../src/database/schema.js";
import {
  assertServiceScope,
  assertWorkspaceAccess,
  AuthError,
} from "../src/modules/auth/auth-service.js";

type DatabaseHandle = ReturnType<typeof createDatabase>;

interface LoginResponseBody {
  data: { token: string };
}

interface PrincipalResponseBody {
  data: { kind: string; workspaceId: string; role: string };
}

interface ErrorResponseBody {
  error: { code: string; message: string };
}

const captureError = (callback: () => void): unknown => {
  try {
    callback();
    return undefined;
  } catch (error) {
    return error;
  }
};

describe("API configuration", () => {
  const validEnvironment = {
    NODE_ENV: "test",
    PORT: "43101",
    DATABASE_URL: "file::memory:",
    PUBLIC_APP_URL: "http://localhost:5173",
    ALLOWED_ORIGINS: "http://localhost:5173",
    AUTH_SECRET: "test-auth-secret-000000000000000000000000",
    WORKER_PAIRING_SECRET: "test-worker-secret-00000000000000000000",
    AGENT_SERVICE_SECRET: "test-agent-secret-000000000000000000000",
  } satisfies NodeJS.ProcessEnv;

  it("accepts normal unrelated process variables while validating declared keys", () => {
    expect(loadApiConfig({ ...validEnvironment, SYSTEMROOT: "C:\\Windows" })).toMatchObject({
      nodeEnv: "test",
      port: 43_101,
      databasePath: ":memory:",
    });
  });

  it("rejects short authentication secrets", () => {
    expect(() => loadApiConfig({ ...validEnvironment, AUTH_SECRET: "too-short" })).toThrow();
  });
});

describe("T01 migrations and authentication", () => {
  let database: DatabaseHandle;

  beforeEach(async () => {
    database = createDatabase(":memory:");
    await runMigrations(database.db);
    await seedFictionalWorkspace(database.db);
  });

  afterEach(() => {
    database.close();
  });

  it("migrates and idempotently seeds the fictional workspace and employee", async () => {
    await seedFictionalWorkspace(database.db);
    expect(
      await database.db
        .select()
        .from(workspaces)
        .where(eq(workspaces.id, FICTIONAL_WORKSPACE_ID))
        .all(),
    ).toHaveLength(1);
    expect(
      (
        await database.db
          .select()
          .from(employees)
          .where(eq(employees.id, FICTIONAL_EMPLOYEE_ID))
          .get()
      )?.email,
    ).toBe("ava.patel@example.test");
  });

  it("logs in with a hashed password, returns context, and revokes logout", async () => {
    const { app, auth } = createApp(database.db);
    await auth.provisionWorkspaceUser({
      workspaceId: FICTIONAL_WORKSPACE_ID,
      email: "admin@example.test",
      password: "Valid-test-password-1!",
      displayName: "Test Admin",
      role: "admin",
    });

    const login = await request(app).post("/api/v1/auth/login").send({
      workspaceId: FICTIONAL_WORKSPACE_ID,
      email: "ADMIN@example.test",
      password: "Valid-test-password-1!",
    });
    expect(login.status).toBe(200);
    const loginBody = login.body as LoginResponseBody;
    const token = loginBody.data.token;

    const me = await request(app)
      .get("/api/v1/auth/me")
      .set("authorization", `Bearer ${token}`);
    expect(me.status).toBe(200);
    const meBody = me.body as PrincipalResponseBody;
    expect(meBody.data).toMatchObject({
      kind: "user",
      workspaceId: FICTIONAL_WORKSPACE_ID,
      role: "admin",
    });

    expect(
      (await request(app).post("/api/v1/auth/logout").set("authorization", `Bearer ${token}`))
        .status,
    ).toBe(200);
    expect(
      (await request(app).get("/api/v1/auth/me").set("authorization", `Bearer ${token}`))
        .status,
    ).toBe(401);
  });

  it("rejects invalid credentials without revealing which field failed", async () => {
    const { app, auth } = createApp(database.db);
    await auth.provisionWorkspaceUser({
      workspaceId: FICTIONAL_WORKSPACE_ID,
      email: "admin@example.test",
      password: "Valid-test-password-1!",
      displayName: "Test Admin",
      role: "admin",
    });

    const response = await request(app).post("/api/v1/auth/login").send({
      workspaceId: FICTIONAL_WORKSPACE_ID,
      email: "admin@example.test",
      password: "Wrong-test-password-1!",
    });
    expect(response.status).toBe(401);
    const responseBody = response.body as ErrorResponseBody;
    expect(responseBody.error.code).toBe("AUTHENTICATION_REQUIRED");
    expect(responseBody.error.message).toContain("email, password, or workspace");
  });

  it("rejects cross-tenant access", async () => {
    await database.db.insert(workspaces).values({
      id: "workspace_other",
      slug: "other",
      name: "Other Workspace",
    }).run();
    const { auth } = createApp(database.db);
    await auth.provisionWorkspaceUser({
      workspaceId: FICTIONAL_WORKSPACE_ID,
      email: "admin@example.test",
      password: "Valid-test-password-1!",
      displayName: "Test Admin",
      role: "admin",
    });
    const session = await auth.login({
      workspaceId: FICTIONAL_WORKSPACE_ID,
      email: "admin@example.test",
      password: "Valid-test-password-1!",
    });

    const error = captureError(() => {
      assertWorkspaceAccess(session.principal, "workspace_other");
    });
    expect(error).toBeInstanceOf(AuthError);
    expect((error as AuthError).code).toBe("FORBIDDEN");
  });

  it("authenticates scoped service tokens and rejects the wrong scope", async () => {
    const { auth } = createApp(database.db);
    const issued = await auth.issueServiceToken({
      workspaceId: FICTIONAL_WORKSPACE_ID,
      name: "worker-test",
      scopes: ["worker:connect"],
    });
    const principal = await auth.authenticateBearer(issued.token);

    expect(() => {
      assertServiceScope(principal, "worker:connect");
    }).not.toThrow();
    const error = captureError(() => {
      assertServiceScope(principal, "agent:dispatch");
    });
    expect(error).toBeInstanceOf(AuthError);
    expect((error as AuthError).code).toBe("FORBIDDEN");
  });
});
