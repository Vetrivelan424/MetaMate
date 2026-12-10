import { eq } from "drizzle-orm";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createApp } from "../src/app.js";
import { createDatabase } from "../src/database/client.js";
import { runMigrations } from "../src/database/migrate.js";
import { FICTIONAL_WORKSPACE_ID, seedFictionalWorkspace } from "../src/database/seed.js";
import { demoLinks, workspaces } from "../src/database/schema.js";

type DatabaseHandle = ReturnType<typeof createDatabase>;

describe("C01 registered products and revocable guest links", () => {
  let database: DatabaseHandle;
  let api: ReturnType<typeof createApp>;
  let adminToken: string;
  let productId: string;

  beforeEach(async () => {
    database = createDatabase(":memory:");
    await runMigrations(database.db);
    await seedFictionalWorkspace(database.db);
    api = createApp(database.db);
    await api.auth.provisionWorkspaceUser({
      workspaceId: FICTIONAL_WORKSPACE_ID,
      email: "product-admin@example.test",
      password: "Valid-test-password-1!",
      displayName: "Product Admin",
      role: "admin",
    });
    adminToken = (await api.auth.login({
      workspaceId: FICTIONAL_WORKSPACE_ID,
      email: "product-admin@example.test",
      password: "Valid-test-password-1!",
    })).token;
    const created = await request(api.app).post("/api/v1/products")
      .set("authorization", `Bearer ${adminToken}`)
      .send({ name: "LogiFlow Sandbox", authorizedOrigin: "http://localhost:5174" });
    expect(created.status).toBe(201);
    productId = (created.body as { data: { id: string } }).data.id;
  });

  afterEach(() => { database.close(); });

  it("resolves an authorized link, reports actual unavailable readiness, and denies revoked/invalid links", async () => {
    const readiness = await request(api.app).get(`/api/v1/products/${productId}/readiness`)
      .set("authorization", `Bearer ${adminToken}`);
    expect(readiness.status).toBe(200);
    expect(readiness.body).toMatchObject({ data: {
      productId, hasPairedWorker: false, workerOnline: false,
      agentReady: false, captureReady: false, canStart: false,
    } });

    const issued = await request(api.app).post("/api/v1/demo-links")
      .set("authorization", `Bearer ${adminToken}`).send({ productId });
    expect(issued.status).toBe(201);
    const link = (issued.body as { data: { id: string; slug: string } }).data;
    expect(issued.headers["cache-control"]).toBe("no-store");
    const stored = await database.db.select().from(demoLinks).where(eq(demoLinks.id, link.id)).get();
    expect(stored?.slugHash).not.toBe(link.slug);

    const guest = await request(api.app).get(`/api/v1/demo-links/${link.slug}`);
    expect(guest.status).toBe(200);
    expect(guest.body).toMatchObject({ data: {
      productId, productName: "LogiFlow Sandbox", authorizedOrigin: "http://localhost:5174",
      readiness: { canStart: false },
    } });
    expect((await request(api.app).get("/api/v1/demo-links/not-real")).status).toBe(404);

    expect((await request(api.app).post(`/api/v1/demo-links/${link.id}/revoke`)
      .set("authorization", `Bearer ${adminToken}`)).status).toBe(200);
    expect((await request(api.app).get(`/api/v1/demo-links/${link.slug}`)).status).toBe(404);
  });

  it("denies expired links, cross-tenant product access and unregistered pairing", async () => {
    const issued = await request(api.app).post("/api/v1/demo-links")
      .set("authorization", `Bearer ${adminToken}`).send({ productId });
    const link = (issued.body as { data: { id: string; slug: string } }).data;
    await database.db.update(demoLinks).set({ expiresAt: "2020-01-01T00:00:00.000Z" })
      .where(eq(demoLinks.id, link.id)).run();
    expect((await request(api.app).get(`/api/v1/demo-links/${link.slug}`)).status).toBe(404);

    await database.db.insert(workspaces).values({
      id: "workspace_other", slug: "other", name: "Other Workspace",
    }).run();
    await api.auth.provisionWorkspaceUser({
      workspaceId: "workspace_other", email: "other-product-admin@example.test",
      password: "Valid-test-password-1!", displayName: "Other Admin", role: "admin",
    });
    const otherToken = (await api.auth.login({
      workspaceId: "workspace_other", email: "other-product-admin@example.test",
      password: "Valid-test-password-1!",
    })).token;
    expect((await request(api.app).get(`/api/v1/products/${productId}`)
      .set("authorization", `Bearer ${otherToken}`)).status).toBe(404);
    expect((await request(api.app).post("/api/v1/demo-links")
      .set("authorization", `Bearer ${otherToken}`).send({ productId })).status).toBe(404);
    expect((await request(api.app).post(`/api/v1/demo-links/${link.id}/revoke`)
      .set("authorization", `Bearer ${otherToken}`)).status).toBe(404);
    expect((await request(api.app).post("/api/v1/workers/pair")
      .set("authorization", `Bearer ${otherToken}`)
      .send({ productId, authorizedOrigin: "http://localhost:5174" })).status).toBe(404);
  });
});
