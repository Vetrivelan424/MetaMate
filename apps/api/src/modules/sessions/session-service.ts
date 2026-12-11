import { randomUUID } from "node:crypto";

import { and, eq, gt, isNull } from "drizzle-orm";

import type { Database } from "../../database/client.js";
import { browserWorkers, demoLinks, demoSessions } from "../../database/schema.js";
import type { LiveKitRoomService } from "../livekit/room-service.js";
import { AuthService } from "../auth/auth-service.js";
import { ProductService } from "../products/product-service.js";

export class SessionError extends Error {
  constructor(public readonly code: "NOT_FOUND" | "WORKER_UNAVAILABLE" | "INVALID_STATE", message: string) {
    super(message);
    this.name = "SessionError";
  }
}

export interface SessionWorkerGateway {
  assignSession(workspaceId: string, workerId: string, sessionId: string, productId: string, roomName: string): void;
}

export class SessionService {
  private readonly auth: AuthService;
  constructor(
    private readonly db: Database,
    private readonly products: ProductService,
    private readonly rooms: Pick<LiveKitRoomService, "createRoom" | "deleteRoom" | "dispatchAgent" | "participantToken">,
    private readonly gateway: SessionWorkerGateway,
  ) { this.auth = new AuthService(db); }

  async start(slug: string, participantId: string) {
    const link = await this.products.getActiveLink(slug);
    const product = await this.products.get(link.workspaceId, link.productId);
    const now = new Date().toISOString();
    const sessionId = randomUUID();
    const roomName = `metamate-${sessionId}`;
    const workerId = await this.db.transaction(async (transaction) => {
      const currentLink = await transaction.select({ id: demoLinks.id }).from(demoLinks).where(and(
        eq(demoLinks.id, link.id), isNull(demoLinks.revokedAt), gt(demoLinks.expiresAt, now),
      )).get();
      if (!currentLink) throw new SessionError("NOT_FOUND", "Demo link not found");
      const candidate = await transaction.select({ id: browserWorkers.id }).from(browserWorkers).where(and(
        eq(browserWorkers.workspaceId, link.workspaceId),
        eq(browserWorkers.productId, link.productId),
        eq(browserWorkers.authorizedOrigin, product.authorizedOrigin),
        eq(browserWorkers.state, "ready"),
        gt(browserWorkers.leaseExpiresAt, now),
      )).get();
      if (!candidate) throw new SessionError("WORKER_UNAVAILABLE", "No ready worker available");
      const reserved = await transaction.update(browserWorkers).set({ state: "reserved" }).where(and(
        eq(browserWorkers.id, candidate.id),
        eq(browserWorkers.state, "ready"),
        gt(browserWorkers.leaseExpiresAt, now),
      )).run();
      if (reserved.rowsAffected !== 1) throw new SessionError("WORKER_UNAVAILABLE", "Worker was reserved by another session");
      await transaction.insert(demoSessions).values({
        id: sessionId,
        workspaceId: link.workspaceId,
        productId: link.productId,
        linkId: link.id,
        workerId: candidate.id,
        roomName,
        state: "preparing",
      }).run();
      return candidate.id;
    });

    let roomCreated = false;
    let agentPrincipalId: string | undefined;
    try {
      if (await this.rooms.createRoom(sessionId) !== roomName) throw new Error("Unexpected room name");
      roomCreated = true;
      const agentAccess = await this.auth.issueServiceToken({
        workspaceId: link.workspaceId, name: `agent:${sessionId}`,
        scopes: [`agent:session:${sessionId}`], lifetimeSeconds: 30 * 60,
      });
      agentPrincipalId = agentAccess.servicePrincipalId;
      const dispatchId = await this.rooms.dispatchAgent(roomName, sessionId, agentAccess.token);
      const token = await this.rooms.participantToken(roomName, "prospect", participantId);
      this.gateway.assignSession(link.workspaceId, workerId, sessionId, link.productId, roomName);
      return { sessionId, roomName, state: "preparing" as const, workerId, dispatchId, token };
    } catch (error) {
      if (agentPrincipalId) await this.auth.revokeServicePrincipal(agentPrincipalId);
      await this.db.update(demoSessions).set({ state: "failed", failureCode: "PREPARATION_FAILED" })
        .where(eq(demoSessions.id, sessionId)).run();
      await this.db.update(browserWorkers).set({ state: "ready" }).where(and(
        eq(browserWorkers.id, workerId), eq(browserWorkers.state, "reserved"),
        gt(browserWorkers.leaseExpiresAt, new Date().toISOString()),
      )).run();
      if (roomCreated) await this.rooms.deleteRoom(roomName).catch(() => undefined);
      throw error;
    }
  }

  async prospectToken(sessionId: string, slug: string, participantId: string): Promise<string> {
    const link = await this.products.getActiveLink(slug);
    const session = await this.db.select().from(demoSessions).where(and(
      eq(demoSessions.id, sessionId), eq(demoSessions.linkId, link.id),
      eq(demoSessions.workspaceId, link.workspaceId),
    )).get();
    if (!session) throw new SessionError("NOT_FOUND", "Session not found");
    if (session.state !== "preparing" && session.state !== "live") {
      throw new SessionError("INVALID_STATE", "Session is not active");
    }
    return this.rooms.participantToken(session.roomName, "prospect", participantId);
  }

  async guestStatus(sessionId: string, slug: string) {
    const link = await this.products.getActiveLink(slug);
    const session = await this.db.select({
      id: demoSessions.id, state: demoSessions.state, roomName: demoSessions.roomName,
    }).from(demoSessions).where(and(
      eq(demoSessions.id, sessionId), eq(demoSessions.linkId, link.id),
      eq(demoSessions.workspaceId, link.workspaceId),
    )).get();
    if (!session) throw new SessionError("NOT_FOUND", "Session not found");
    return session;
  }

  async workerToken(sessionId: string, workspaceId: string, workerId: string): Promise<string> {
    const session = await this.db.select().from(demoSessions).where(and(
      eq(demoSessions.id, sessionId), eq(demoSessions.workspaceId, workspaceId),
      eq(demoSessions.workerId, workerId),
    )).get();
    if (!session) throw new SessionError("NOT_FOUND", "Session not found");
    if (session.state !== "preparing" && session.state !== "live") {
      throw new SessionError("INVALID_STATE", "Session is not active");
    }
    return this.rooms.participantToken(session.roomName, "worker", workerId);
  }
}
