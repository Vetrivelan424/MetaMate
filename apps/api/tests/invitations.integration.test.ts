import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createApp } from "../src/app.js";
import { createDatabase } from "../src/database/client.js";
import { runMigrations } from "../src/database/migrate.js";
import { FICTIONAL_EMPLOYEE_ID, FICTIONAL_WORKSPACE_ID, seedFictionalWorkspace } from "../src/database/seed.js";
import { employees, expertInvitations } from "../src/database/schema.js";
import { AuthService } from "../src/modules/auth/auth-service.js";
import { ExpertService } from "../src/modules/calendar/expert-service.js";
import { InvitationService } from "../src/modules/handover/invitation-service.js";
import { LiveKitRoomService } from "../src/modules/livekit/room-service.js";
import { ProductService } from "../src/modules/products/product-service.js";
import { SessionService } from "../src/modules/sessions/session-service.js";
import { WorkerService } from "../src/modules/workers/worker-service.js";

type DatabaseHandle = ReturnType<typeof createDatabase>;

describe("H02 invitation authorization and presence state", () => {
  let database: DatabaseHandle;
  let app: ReturnType<typeof createApp>["app"];
  let slug: string;
  let sessionId: string;
  let roomName: string;
  let employeeToken: string;
  let adminToken: string;
  let providerPresent: boolean;

  beforeEach(async () => {
    database = createDatabase(":memory:");
    await runMigrations(database.db);
    await seedFictionalWorkspace(database.db);
    const auth = new AuthService(database.db);
    const products = new ProductService(database.db);
    const experts = new ExpertService(database.db);
    const workers = new WorkerService(database.db, auth);
    await auth.provisionWorkspaceUser({
      workspaceId: FICTIONAL_WORKSPACE_ID, email: "invite-admin@example.test",
      password: "Valid-test-password-1!", displayName: "Invite Admin", role: "admin",
    });
    adminToken = (await auth.login({
      workspaceId: FICTIONAL_WORKSPACE_ID, email: "invite-admin@example.test", password: "Valid-test-password-1!",
    })).token;
    const employeeUserId = await auth.provisionWorkspaceUser({
      workspaceId: FICTIONAL_WORKSPACE_ID, email: "ava.account@example.test",
      password: "Valid-test-password-1!", displayName: "Ava Patel", role: "employee",
    });
    await database.db.update(employees).set({ userId: employeeUserId })
      .where(eq(employees.id, FICTIONAL_EMPLOYEE_ID)).run();
    employeeToken = (await auth.login({
      workspaceId: FICTIONAL_WORKSPACE_ID, email: "ava.account@example.test", password: "Valid-test-password-1!",
    })).token;
    const product = await products.register(FICTIONAL_WORKSPACE_ID, {
      name: "LogiFlow", authorizedOrigin: "http://localhost:5174",
    });
    const paired = await workers.pair(FICTIONAL_WORKSPACE_ID, {
      productId: product.id, authorizedOrigin: "http://localhost:5174",
    });
    await workers.heartbeat(paired.workerId, "ready");
    slug = (await products.createLink(FICTIONAL_WORKSPACE_ID, product.id)).slug;
    providerPresent = false;
    const rooms: Pick<LiveKitRoomService, "createRoom" | "deleteRoom" | "dispatchAgent" | "participantToken" | "participantPresent"> = {
      createRoom: (id) => Promise.resolve(`metamate-${id}`),
      deleteRoom: () => Promise.resolve(),
      dispatchAgent: () => Promise.resolve("dispatch-test"),
      participantToken: (_room, role, id) => Promise.resolve(`test-token-${role}:${id}`),
      participantPresent: () => Promise.resolve(providerPresent),
    };
    const sessions = new SessionService(database.db, products, rooms, { assignSession: () => undefined });
    const invitations = new InvitationService(database.db, products, experts, rooms);
    app = createApp(database.db, sessions, invitations).app;
    const created = await request(app).post("/api/v1/sessions")
      .send({ slug, participantId: randomUUID(), consent: true });
    expect(created.status).toBe(201);
    sessionId = (created.body as { data: { sessionId: string; roomName: string } }).data.sessionId;
    roomName = (created.body as { data: { roomName: string } }).data.roomName;
    const start = new Date(Date.now() - 60_000).toISOString();
    const end = new Date(Date.now() + 2 * 3_600_000).toISOString();
    await experts.setAvailability(FICTIONAL_WORKSPACE_ID, FICTIONAL_EMPLOYEE_ID, [{ startUtc: start, endUtc: end }]);
    await experts.setPresence(FICTIONAL_WORKSPACE_ID, FICTIONAL_EMPLOYEE_ID, "available");
  });

  afterEach(() => { database.close(); });

  const escalation = (currentSlug: string, consent: boolean) => ({
    slug: currentSlug, consent, expertise: "product", question: "Can this workflow support custom approvals?",
  });

  it("requires consent, scopes invite to employee, and joins only after server presence", async () => {
    expect((await request(app).post(`/api/v1/sessions/${sessionId}/escalate`)
      .send(escalation(slug, false))).status).toBe(400);
    const issued = await request(app).post(`/api/v1/sessions/${sessionId}/escalate`)
      .send(escalation(slug, true));
    expect(issued.status).toBe(201);
    const inviteId = (issued.body as { data: { id: string } }).data.id;
    expect((await request(app).get("/api/v1/invitations").set("authorization", `Bearer ${employeeToken}`)).body)
      .toMatchObject({ data: [{ id: inviteId, state: "invited" }] });
    expect((await request(app).get("/api/v1/invitations").set("authorization", `Bearer ${adminToken}`)).status).toBe(403);
    const accepted = await request(app).post(`/api/v1/invitations/${inviteId}/respond`)
      .set("authorization", `Bearer ${employeeToken}`).send({ decision: "accept" });
    expect(accepted.status).toBe(200);
    expect(accepted.body).toMatchObject({ data: {
      id: inviteId, state: "accepted", roomName, token: `test-token-expert:${inviteId}`,
    } });
    expect((await request(app).post(`/api/v1/invitations/${inviteId}/verify-join`)
      .set("authorization", `Bearer ${employeeToken}`)).body)
      .toMatchObject({ data: { joined: false, state: "accepted" } });
    expect((await request(app).get(`/api/v1/sessions/${sessionId}/invitations`)
      .set("authorization", `Bearer ${slug}`)).body)
      .toMatchObject({ data: [{ id: inviteId, state: "accepted" }] });
    providerPresent = true;
    expect((await request(app).post(`/api/v1/invitations/${inviteId}/verify-join`)
      .set("authorization", `Bearer ${employeeToken}`)).body)
      .toMatchObject({ data: { joined: true, state: "joined" } });
    expect((await request(app).get(`/api/v1/sessions/${sessionId}/invitations`)
      .set("authorization", `Bearer ${slug}`)).body)
      .toMatchObject({ data: [{ id: inviteId, state: "joined" }] });
    providerPresent = false;
    expect((await request(app).post(`/api/v1/invitations/${inviteId}/verify-join`)
      .set("authorization", `Bearer ${employeeToken}`)).body)
      .toMatchObject({ data: { joined: false, state: "accepted" } });
    expect((await request(app).get(`/api/v1/sessions/${sessionId}/invitations`)
      .set("authorization", `Bearer ${slug}`)).body)
      .toMatchObject({ data: [{ id: inviteId, state: "accepted" }] });
  });

  it("denies expired and duplicate invitations without a live join claim", async () => {
    const issued = await request(app).post(`/api/v1/sessions/${sessionId}/escalate`)
      .send(escalation(slug, true));
    expect(issued.status).toBe(201);
    const inviteId = (issued.body as { data: { id: string } }).data.id;
    expect((await request(app).post(`/api/v1/sessions/${sessionId}/escalate`)
      .send(escalation(slug, true))).status).toBe(409);
    await database.db.update(expertInvitations).set({ expiresAt: "2020-01-01T00:00:00.000Z" })
      .where(eq(expertInvitations.id, inviteId)).run();
    expect((await request(app).post(`/api/v1/invitations/${inviteId}/respond`)
      .set("authorization", `Bearer ${employeeToken}`).send({ decision: "accept" })).status).toBe(409);
    expect((await request(app).get(`/api/v1/sessions/${sessionId}/invitations`)
      .set("authorization", `Bearer ${slug}`)).body)
      .toMatchObject({ data: [{ id: inviteId, state: "expired", joinedAt: null }] });
  });

  it("rejects a different employee and records a real decline without issuing a token", async () => {
    const issued = await request(app).post(`/api/v1/sessions/${sessionId}/escalate`)
      .send(escalation(slug, true));
    const inviteId = (issued.body as { data: { id: string } }).data.id;
    const otherUserId = await new AuthService(database.db).provisionWorkspaceUser({
      workspaceId: FICTIONAL_WORKSPACE_ID, email: "other-employee@example.test",
      password: "Valid-test-password-1!", displayName: "Other Employee", role: "employee",
    });
    expect(otherUserId).toBeTruthy();
    const otherToken = (await new AuthService(database.db).login({
      workspaceId: FICTIONAL_WORKSPACE_ID, email: "other-employee@example.test",
      password: "Valid-test-password-1!",
    })).token;
    expect((await request(app).post(`/api/v1/invitations/${inviteId}/respond`)
      .set("authorization", `Bearer ${otherToken}`).send({ decision: "accept" })).status).toBe(404);
    const declined = await request(app).post(`/api/v1/invitations/${inviteId}/respond`)
      .set("authorization", `Bearer ${employeeToken}`).send({ decision: "decline" });
    expect(declined.status).toBe(200);
    expect(declined.body).toMatchObject({ data: { id: inviteId, state: "declined" } });
    expect((declined.body as { data: { token?: string } }).data.token).toBeUndefined();
    expect((await request(app).post(`/api/v1/invitations/${inviteId}/verify-join`)
      .set("authorization", `Bearer ${employeeToken}`)).status).toBe(409);
  });
});
