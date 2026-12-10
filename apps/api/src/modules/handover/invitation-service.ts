import { randomUUID } from "node:crypto";

import { and, eq, gt, inArray, lt } from "drizzle-orm";

import type { EscalationRequest } from "@metamate/shared";

import type { Database } from "../../database/client.js";
import { demoSessions, employees, expertInvitations } from "../../database/schema.js";
import type { LiveKitRoomService } from "../livekit/room-service.js";
import { ProductService } from "../products/product-service.js";
import { ExpertService } from "../calendar/expert-service.js";

export class InvitationError extends Error {
  constructor(public readonly code: "NOT_FOUND" | "INVALID_STATE" | "RESOURCE_CONFLICT", message: string) {
    super(message);
    this.name = "InvitationError";
  }
}

export class InvitationService {
  constructor(
    private readonly db: Database,
    private readonly products: ProductService,
    private readonly experts: ExpertService,
    private readonly rooms: Pick<LiveKitRoomService, "participantToken" | "participantPresent">,
  ) {}

  async escalate(sessionId: string, input: EscalationRequest) {
    await this.expire();
    const link = await this.products.getActiveLink(input.slug);
    const session = await this.db.select().from(demoSessions).where(and(
      eq(demoSessions.id, sessionId), eq(demoSessions.linkId, link.id),
      eq(demoSessions.workspaceId, link.workspaceId),
    )).get();
    if (!session) throw new InvitationError("NOT_FOUND", "Session not found");
    if (session.state !== "preparing" && session.state !== "live") {
      throw new InvitationError("INVALID_STATE", "Session is not active");
    }
    const existing = await this.db.select({ id: expertInvitations.id }).from(expertInvitations).where(and(
      eq(expertInvitations.sessionId, sessionId),
      inArray(expertInvitations.state, ["invited", "accepted", "joined"]),
    )).get();
    if (existing) throw new InvitationError("INVALID_STATE", "An expert invitation is already active");
    const now = Date.now();
    const candidates = await this.experts.available(link.workspaceId, {
      expertise: input.expertise,
      startUtc: new Date(now).toISOString(),
      endUtc: new Date(now + 30 * 60_000).toISOString(),
    });
    const expert = candidates.find((candidate) => candidate.userId !== null);
    if (!expert) throw new InvitationError("RESOURCE_CONFLICT", "No connected expert account is available");
    const id = randomUUID();
    const expiresAt = new Date(now + 5 * 60_000).toISOString();
    await this.db.insert(expertInvitations).values({
      id, workspaceId: link.workspaceId, sessionId, employeeId: expert.id,
      expertise: input.expertise, question: input.question, state: "invited", expiresAt,
    }).run();
    return { id, sessionId, employeeId: expert.id, expertName: expert.displayName, state: "invited" as const, expiresAt };
  }

  private async expire() {
    await this.db.update(expertInvitations).set({ state: "expired" }).where(and(
      inArray(expertInvitations.state, ["invited", "accepted"]),
      lt(expertInvitations.expiresAt, new Date().toISOString()),
    )).run();
  }

  async listForEmployee(workspaceId: string, userId: string) {
    await this.expire();
    return this.db.select({
      id: expertInvitations.id, sessionId: expertInvitations.sessionId,
      question: expertInvitations.question, expertise: expertInvitations.expertise,
      state: expertInvitations.state, expiresAt: expertInvitations.expiresAt,
    }).from(expertInvitations).innerJoin(employees, eq(employees.id, expertInvitations.employeeId))
      .where(and(eq(expertInvitations.workspaceId, workspaceId), eq(employees.userId, userId)))
      .orderBy(expertInvitations.createdAt).all();
  }

  async respond(invitationId: string, workspaceId: string, userId: string, decision: "accept" | "decline") {
    await this.expire();
    const invitation = await this.db.select({
      id: expertInvitations.id, state: expertInvitations.state,
      sessionId: expertInvitations.sessionId, roomName: demoSessions.roomName,
    }).from(expertInvitations)
      .innerJoin(employees, eq(employees.id, expertInvitations.employeeId))
      .innerJoin(demoSessions, eq(demoSessions.id, expertInvitations.sessionId))
      .where(and(eq(expertInvitations.id, invitationId), eq(expertInvitations.workspaceId, workspaceId),
        eq(employees.userId, userId))).get();
    if (!invitation) throw new InvitationError("NOT_FOUND", "Invitation not found");
    if (invitation.state !== "invited") throw new InvitationError("INVALID_STATE", "Invitation is no longer pending");
    const state = decision === "accept" ? "accepted" : "declined";
    const token = decision === "accept"
      ? await this.rooms.participantToken(invitation.roomName, "expert", invitationId)
      : undefined;
    const changed = await this.db.update(expertInvitations).set({ state, respondedAt: new Date().toISOString() })
      .where(and(eq(expertInvitations.id, invitationId), eq(expertInvitations.state, "invited"),
        gt(expertInvitations.expiresAt, new Date().toISOString()))).run();
    if (changed.rowsAffected !== 1) throw new InvitationError("INVALID_STATE", "Invitation expired or already answered");
    if (decision === "decline") return { id: invitationId, state };
    return { id: invitationId, state, roomName: invitation.roomName, token };
  }

  async verifyJoined(invitationId: string, workspaceId: string, userId: string) {
    await this.expire();
    const invitation = await this.db.select({
      id: expertInvitations.id, state: expertInvitations.state, roomName: demoSessions.roomName,
    }).from(expertInvitations)
      .innerJoin(employees, eq(employees.id, expertInvitations.employeeId))
      .innerJoin(demoSessions, eq(demoSessions.id, expertInvitations.sessionId))
      .where(and(eq(expertInvitations.id, invitationId), eq(expertInvitations.workspaceId, workspaceId),
        eq(employees.userId, userId))).get();
    if (!invitation) throw new InvitationError("NOT_FOUND", "Invitation not found");
    if (invitation.state !== "accepted" && invitation.state !== "joined") {
      throw new InvitationError("INVALID_STATE", "Invitation not accepted");
    }
    const joined = await this.rooms.participantPresent(invitation.roomName, `expert:${invitationId}`);
    if (joined && invitation.state !== "joined") {
      await this.db.update(expertInvitations).set({ state: "joined", joinedAt: new Date().toISOString() })
        .where(and(eq(expertInvitations.id, invitationId), eq(expertInvitations.state, "accepted"))).run();
    } else if (!joined && invitation.state === "joined") {
      await this.db.update(expertInvitations).set({ state: "accepted" })
        .where(and(eq(expertInvitations.id, invitationId), eq(expertInvitations.state, "joined"))).run();
    }
    return { id: invitationId, joined, state: joined ? "joined" : "accepted" };
  }

  async guestStatus(sessionId: string, slug: string) {
    const link = await this.products.getActiveLink(slug);
    const session = await this.db.select({ id: demoSessions.id, roomName: demoSessions.roomName }).from(demoSessions).where(and(
      eq(demoSessions.id, sessionId), eq(demoSessions.linkId, link.id),
      eq(demoSessions.workspaceId, link.workspaceId),
    )).get();
    if (!session) throw new InvitationError("NOT_FOUND", "Session not found");
    await this.expire();
    const rows = await this.db.select({
      id: expertInvitations.id, expertName: employees.displayName,
      state: expertInvitations.state, expiresAt: expertInvitations.expiresAt,
      joinedAt: expertInvitations.joinedAt,
    }).from(expertInvitations).innerJoin(employees, eq(employees.id, expertInvitations.employeeId))
      .where(eq(expertInvitations.sessionId, sessionId)).all();
    for (const invitation of rows) {
      if (invitation.state !== "accepted" && invitation.state !== "joined") continue;
      const present = await this.rooms.participantPresent(session.roomName, `expert:${invitation.id}`);
      if (present && invitation.state === "accepted") {
        invitation.state = "joined";
        invitation.joinedAt = new Date().toISOString();
        await this.db.update(expertInvitations).set({ state: "joined", joinedAt: invitation.joinedAt })
          .where(eq(expertInvitations.id, invitation.id)).run();
      } else if (!present && invitation.state === "joined") {
        invitation.state = "accepted";
        await this.db.update(expertInvitations).set({ state: "accepted" })
          .where(eq(expertInvitations.id, invitation.id)).run();
      }
    }
    return rows;
  }
}
