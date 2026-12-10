import { createServer, type Server as HttpServer } from "node:http";
import type { AddressInfo } from "node:net";
import { randomUUID } from "node:crypto";

import { io, type Socket } from "socket.io-client";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { BrowserCommand, BrowserResult, WorkerPairingResponse } from "@metamate/shared";

import { createApp } from "../src/app.js";
import { createDatabase } from "../src/database/client.js";
import { runMigrations } from "../src/database/migrate.js";
import { FICTIONAL_WORKSPACE_ID, seedFictionalWorkspace } from "../src/database/seed.js";
import { LiveKitRoomService } from "../src/modules/livekit/room-service.js";
import { ProductService } from "../src/modules/products/product-service.js";
import { SessionService } from "../src/modules/sessions/session-service.js";
import { WorkerGateway } from "../src/realtime/worker-gateway.js";

type DatabaseHandle = ReturnType<typeof createDatabase>;

const event = (type: string, workspaceId: string, payload: unknown, sessionId?: string) => ({
  type, eventId: randomUUID(), timestamp: new Date().toISOString(), workspaceId,
  ...(sessionId ? { sessionId } : {}), payload,
});

describe("T02 worker pairing and authenticated command transport", () => {
  let database: DatabaseHandle;
  let server: HttpServer;
  let gateway: WorkerGateway;
  let client: Socket | undefined;
  let app: ReturnType<typeof createApp>["app"];
  let adminToken: string;
  let productId: string;

  beforeEach(async () => {
    database = createDatabase(":memory:");
    await runMigrations(database.db);
    await seedFictionalWorkspace(database.db);
    const api = createApp(database.db);
    app = api.app;
    await api.auth.provisionWorkspaceUser({
      workspaceId: FICTIONAL_WORKSPACE_ID,
      email: "worker-admin@example.test",
      password: "Valid-test-password-1!",
      displayName: "Worker Admin",
      role: "admin",
    });
    adminToken = (await api.auth.login({
      workspaceId: FICTIONAL_WORKSPACE_ID,
      email: "worker-admin@example.test",
      password: "Valid-test-password-1!",
    })).token;
    const product = await request(app).post("/api/v1/products")
      .set("authorization", `Bearer ${adminToken}`)
      .send({ name: "Test Product", authorizedOrigin: "http://localhost:5174" });
    expect(product.status).toBe(201);
    productId = (product.body as { data: { id: string } }).data.id;
    server = createServer(app);
    gateway = new WorkerGateway(server, api.workers, ["http://localhost:5173"]);
    await new Promise<void>((resolve) => { server.listen(0, "127.0.0.1", resolve); });
  });

  afterEach(async () => {
    client?.disconnect();
    await gateway.close();
    database.close();
  });

  const pair = async (appInstance: typeof app, token: string): Promise<WorkerPairingResponse> => {
    const response = await request(appInstance).post("/api/v1/workers/pair")
      .set("authorization", `Bearer ${token}`)
      .send({ productId, authorizedOrigin: "http://localhost:5174" });
    expect(response.status).toBe(201);
    return (response.body as { data: WorkerPairingResponse }).data;
  };

  const connect = (httpServer: HttpServer, auth: Record<string, string>): Socket => {
    const address = httpServer.address() as AddressInfo;
    return io(`http://127.0.0.1:${String(address.port)}`, {
      auth, transports: ["websocket"], reconnection: false,
    });
  };

  const connected = async (socket: Socket): Promise<void> => new Promise((resolve, reject) => {
    socket.once("connect", resolve);
    socket.once("connect_error", reject);
  });

  it("pairs only an authenticated administrator and validates authorized origin", async () => {
    expect((await request(app).post("/api/v1/workers/pair").send({
      productId: "product_test", authorizedOrigin: "http://localhost:5174",
    })).status).toBe(401);
    expect((await request(app).post("/api/v1/workers/pair")
      .set("authorization", `Bearer ${adminToken}`)
      .send({ productId: "product_test", authorizedOrigin: "http://localhost:5174/private" })).status).toBe(400);
    expect((await request(app).post("/api/v1/workers/pair")
      .set("authorization", `Bearer ${adminToken}`)
      .send({ productId: "product_test", authorizedOrigin: "http://untrusted.example.test" })).status).toBe(400);
    const paired = await pair(app, adminToken);
    expect(paired).toMatchObject({ workspaceId: FICTIONAL_WORKSPACE_ID, productId });
    expect(paired.token).toBeTruthy();
  });

  it("rejects invalid token, wrong workspace and wrong worker on socket handshake", async () => {
    const paired = await pair(app, adminToken);
    for (const auth of [
      { token: "invalid", workerId: paired.workerId, workspaceId: paired.workspaceId },
      { token: paired.token, workerId: paired.workerId, workspaceId: "workspace_other" },
      { token: paired.token, workerId: "worker_other", workspaceId: paired.workspaceId },
    ]) {
      const socket = connect(server, auth);
      const error = await new Promise<Error>((resolve) => { socket.once("connect_error", resolve); });
      expect(error.message).toBe("Worker authentication failed");
      socket.disconnect();
    }
  });

  it("accepts a correlated result while rejecting wrong-worker and late results", async () => {
    const paired = await pair(app, adminToken);
    client = connect(server, { token: paired.token, workerId: paired.workerId, workspaceId: paired.workspaceId });
    await connected(client);
    const heartbeat = await client.timeout(2_000).emitWithAck("worker:heartbeat", event(
      "worker:heartbeat", paired.workspaceId, { workerId: paired.workerId, state: "idle" },
    )) as { ok: boolean; leaseExpiresAt: string };
    expect(heartbeat.ok).toBe(true);
    expect(Date.parse(heartbeat.leaseExpiresAt)).toBeGreaterThan(Date.now());

    const sessionId = "session_test";
    const assigned = new Promise<unknown>((resolve) => { client?.once("session:assigned", resolve); });
    gateway.assignSession(paired.workspaceId, paired.workerId, sessionId, productId, "metamate-session_test");
    expect(await assigned).toMatchObject({
      type: "session:assigned", sessionId,
      payload: { workerId: paired.workerId, productId, roomName: "metamate-session_test" },
    });
    const command: BrowserCommand = {
      action: "observe", sessionId, workerId: paired.workerId,
      commandId: randomUUID(), snapshotId: "snapshot_test", timeoutMs: 1_000,
    };
    const result: BrowserResult = {
      sessionId, workerId: paired.workerId, commandId: command.commandId,
      success: true, verified: true, currentUrl: "http://localhost:5174/shipments",
      newSnapshotId: "snapshot_next", evidence: { summary: "Shipments visible", visibleText: [], elementIds: [] },
      durationMs: 12,
    };
    const received = new Promise<void>((resolve, reject) => {
      client?.once("browser:execute", (raw: unknown) => {
        void (async () => {
          expect(raw).toMatchObject({ type: "browser:execute", payload: command });
          const wrong = await client?.timeout(2_000).emitWithAck("browser:result", event(
            "browser:result", paired.workspaceId, { ...result, workerId: "worker_other" }, sessionId,
          )) as { ok: boolean };
          expect(wrong.ok).toBe(false);
          const valid = await client?.timeout(2_000).emitWithAck("browser:result", event(
            "browser:result", paired.workspaceId, result, sessionId,
          )) as { ok: boolean };
          expect(valid.ok).toBe(true);
          resolve();
        })().catch(reject);
      });
    });
    const response = await gateway.execute(paired.workspaceId, command);
    await received;
    expect(response).toEqual(result);
    const late = await client.timeout(2_000).emitWithAck("browser:result", event(
      "browser:result", paired.workspaceId, result, sessionId,
    )) as { ok: boolean };
    expect(late.ok).toBe(false);
    await expect(gateway.execute(paired.workspaceId, command)).rejects.toThrow("scope unavailable");
    const timedOut = { ...command, commandId: randomUUID(), timeoutMs: 100 };
    await expect(gateway.execute(paired.workspaceId, timedOut)).rejects.toThrow("timed out");
    const afterTimeout = await client.timeout(2_000).emitWithAck("browser:result", event(
      "browser:result", paired.workspaceId, { ...result, commandId: timedOut.commandId }, sessionId,
    )) as { ok: boolean };
    expect(afterTimeout.ok).toBe(false);
    await expect(gateway.execute("workspace_other", { ...command, commandId: randomUUID() }))
      .rejects.toThrow("scope unavailable");
  });

  it("assigns a persisted session to the real socket once and rejects a competing start", async () => {
    const paired = await pair(app, adminToken);
    client = connect(server, { token: paired.token, workerId: paired.workerId, workspaceId: paired.workspaceId });
    await connected(client);
    const heartbeat = await client.timeout(2_000).emitWithAck("worker:heartbeat", event(
      "worker:heartbeat", paired.workspaceId, { workerId: paired.workerId, state: "ready" },
    )) as { ok: boolean };
    expect(heartbeat.ok).toBe(true);

    const products = new ProductService(database.db);
    const link = await products.createLink(FICTIONAL_WORKSPACE_ID, productId);
    const rooms: Pick<LiveKitRoomService, "createRoom" | "deleteRoom" | "dispatchAgent" | "participantToken"> = {
      createRoom: (sessionId) => Promise.resolve(`metamate-${sessionId}`),
      deleteRoom: () => Promise.resolve(),
      dispatchAgent: () => Promise.resolve("dispatch-local"),
      participantToken: () => Promise.resolve("test-only-token"),
    };
    const sessions = new SessionService(database.db, products, rooms, gateway);
    const sessionApp = createApp(database.db, sessions).app;
    const assigned = new Promise<unknown>((resolve) => { client?.once("session:assigned", resolve); });
    const starts = await Promise.all([
      request(sessionApp).post("/api/v1/sessions").send({ slug: link.slug, participantId: randomUUID(), consent: true }),
      request(sessionApp).post("/api/v1/sessions").send({ slug: link.slug, participantId: randomUUID(), consent: true }),
    ]);
    expect(starts.map((response) => response.status).sort()).toEqual([201, 409]);
    const eventPayload = await assigned;
    expect(eventPayload).toMatchObject({
      type: "session:assigned", payload: { workerId: paired.workerId, productId },
    });
  });
});
