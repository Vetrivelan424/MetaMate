import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createApp } from "../src/app.js";
import { AuthService } from "../src/modules/auth/auth-service.js";
import { LiveKitRoomService } from "../src/modules/livekit/room-service.js";
import { ProductService } from "../src/modules/products/product-service.js";
import { SessionService } from "../src/modules/sessions/session-service.js";
import { WorkerService } from "../src/modules/workers/worker-service.js";
import { createDatabase } from "../src/database/client.js";
import { runMigrations } from "../src/database/migrate.js";
import { FICTIONAL_WORKSPACE_ID, seedFictionalWorkspace } from "../src/database/seed.js";
import { browserWorkers, demoSessions, servicePrincipals } from "../src/database/schema.js";

type DatabaseHandle = ReturnType<typeof createDatabase>;

describe("C04 atomic session allocation", () => {
  let database: DatabaseHandle;
  let products: ProductService;
  let workers: WorkerService;
  let workerId: string;
  let workerCredential: string;
  let linkSlug: string;
  let assigned: string[];
  let deleted: string[];
  let failRoom: boolean;
  let failDispatch: boolean;
  let agentCredential: string | undefined;
  let sessions: SessionService;

  beforeEach(async () => {
    database = createDatabase(":memory:");
    await runMigrations(database.db);
    await seedFictionalWorkspace(database.db);
    const auth = new AuthService(database.db);
    products = new ProductService(database.db);
    workers = new WorkerService(database.db, auth);
    const product = await products.register(FICTIONAL_WORKSPACE_ID, {
      name: "LogiFlow", authorizedOrigin: "http://localhost:5174",
    });
    const paired = await workers.pair(FICTIONAL_WORKSPACE_ID, {
      productId: product.id, authorizedOrigin: "http://localhost:5174",
    });
    workerId = paired.workerId;
    workerCredential = paired.token;
    await workers.heartbeat(workerId, "ready");
    linkSlug = (await products.createLink(FICTIONAL_WORKSPACE_ID, product.id)).slug;
    assigned = [];
    deleted = [];
    failRoom = false;
    failDispatch = false;
    agentCredential = undefined;
    const rooms: Pick<LiveKitRoomService, "createRoom" | "deleteRoom" | "dispatchAgent" | "participantToken"> = {
      createRoom: (sessionId) => failRoom
        ? Promise.reject(new Error("provider unavailable"))
        : Promise.resolve(`metamate-${sessionId}`),
      deleteRoom: (roomName) => { deleted.push(roomName); return Promise.resolve(); },
      dispatchAgent: (_roomName, _sessionId, token) => {
        agentCredential = token;
        return failDispatch ? Promise.reject(new Error("dispatch unavailable")) : Promise.resolve("dispatch-1");
      },
      participantToken: (_roomName, role, participantId) => Promise.resolve(`${role}:${participantId}`),
    };
    sessions = new SessionService(database.db, products, rooms, {
      assignSession: (_workspaceId, assignedWorkerId, sessionId) => {
        expect(assignedWorkerId).toBe(workerId);
        assigned.push(sessionId);
      },
    });
  });

  afterEach(() => { database.close(); });

  it("reserves one ready worker and denies a concurrent second start", async () => {
    const attempts = await Promise.allSettled([
      sessions.start(linkSlug, randomUUID()),
      sessions.start(linkSlug, randomUUID()),
    ]);
    const succeeded = attempts.filter((attempt) => attempt.status === "fulfilled");
    const failed = attempts.filter((attempt) => attempt.status === "rejected");
    expect(succeeded).toHaveLength(1);
    expect(failed).toHaveLength(1);
    const firstResult = succeeded[0];
    if (!firstResult) throw new Error("No session was allocated");
    const first = firstResult.value;
    expect(first.state).toBe("preparing");
    expect(first.workerId).toBe(workerId);
    expect(agentCredential).toBeTruthy();
    const agentPrincipal = await new AuthService(database.db).authenticateBearer(agentCredential ?? "");
    expect(agentPrincipal).toMatchObject({ kind: "service", workspaceId: FICTIONAL_WORKSPACE_ID,
      scopes: [`agent:session:${first.sessionId}`] });
    expect(assigned).toEqual([first.sessionId]);
    expect(await sessions.prospectToken(first.sessionId, linkSlug, randomUUID())).toMatch(/^prospect:/);
    expect(await sessions.workerToken(first.sessionId, FICTIONAL_WORKSPACE_ID, workerId)).toBe(`worker:${workerId}`);
    await expect(sessions.workerToken(first.sessionId, "other-workspace", workerId)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(sessions.workerToken(first.sessionId, FICTIONAL_WORKSPACE_ID, randomUUID())).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(sessions.start(linkSlug, randomUUID())).rejects.toMatchObject({ code: "WORKER_UNAVAILABLE" });
    const worker = await database.db.select().from(browserWorkers).where(eq(browserWorkers.id, workerId)).get();
    expect(worker?.state).toBe("reserved");
    await workers.heartbeat(workerId, "ready");
    const afterHeartbeat = await database.db.select().from(browserWorkers).where(eq(browserWorkers.id, workerId)).get();
    expect(afterHeartbeat?.state).toBe("reserved");
    expect(await database.db.select().from(demoSessions).all()).toHaveLength(1);
  });

  it("marks a provider failure and releases only the unassigned live lease", async () => {
    failRoom = true;
    await expect(sessions.start(linkSlug, randomUUID())).rejects.toThrow("provider unavailable");
    const session = await database.db.select().from(demoSessions).get();
    expect(session).toMatchObject({ state: "failed", failureCode: "PREPARATION_FAILED" });
    expect((await database.db.select().from(browserWorkers).where(eq(browserWorkers.id, workerId)).get())?.state).toBe("ready");
    expect(assigned).toEqual([]);
    expect(deleted).toEqual([]);
    await expect(sessions.prospectToken(session?.id ?? "", linkSlug, randomUUID())).rejects.toMatchObject({ code: "INVALID_STATE" });
  });

  it("revokes the scoped agent credential if dispatch fails", async () => {
    failDispatch = true;
    await expect(sessions.start(linkSlug, randomUUID())).rejects.toThrow("dispatch unavailable");
    expect(agentCredential).toBeTruthy();
    await expect(new AuthService(database.db).authenticateBearer(agentCredential ?? ""))
      .rejects.toMatchObject({ code: "AUTHENTICATION_REQUIRED" });
    expect((await database.db.select().from(servicePrincipals).where(eq(servicePrincipals.name,
      `agent:${(await database.db.select().from(demoSessions).get())?.id ?? ""}`)).get())?.revokedAt).toBeTruthy();
  });

  it("enforces consent and guest/worker authorization at session routes", async () => {
    const app = createApp(database.db, sessions).app;
    const participantId = randomUUID();
    const body = { slug: linkSlug, participantId, consent: true };
    expect((await request(app).post("/api/v1/sessions").send({ ...body, consent: false })).status).toBe(400);
    const created = await request(app).post("/api/v1/sessions").send(body);
    expect(created.status).toBe(201);
    expect(created.headers["cache-control"]).toBe("no-store");
    const sessionId = (created.body as { data: { sessionId: string } }).data.sessionId;
    expect((await request(app).get(`/api/v1/sessions/${sessionId}`)
      .set("authorization", `Bearer ${linkSlug}`)).status).toBe(200);
    expect((await request(app).get(`/api/v1/sessions/${sessionId}`)
      .set("authorization", "Bearer invalid-link")).status).toBe(404);
    expect((await request(app).post(`/api/v1/sessions/${sessionId}/token`)
      .send({ role: "prospect", slug: linkSlug, participantId: randomUUID() })).status).toBe(200);
    expect((await request(app).post(`/api/v1/sessions/${sessionId}/token`)
      .send({ role: "worker", workspaceId: FICTIONAL_WORKSPACE_ID, workerId })).status).toBe(401);
    expect((await request(app).post(`/api/v1/sessions/${sessionId}/token`)
      .set("authorization", `Bearer ${workerCredential}`)
      .send({ role: "worker", workspaceId: FICTIONAL_WORKSPACE_ID, workerId })).status).toBe(200);
    expect((await request(app).post(`/api/v1/sessions/${sessionId}/token`)
      .set("authorization", `Bearer ${workerCredential}`)
      .send({ role: "worker", workspaceId: FICTIONAL_WORKSPACE_ID, workerId: randomUUID() })).status).toBe(403);
  });
});
