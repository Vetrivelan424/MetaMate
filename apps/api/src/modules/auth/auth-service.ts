import { createHash, randomBytes, randomUUID } from "node:crypto";

import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";

import type { ParticipantRole } from "@metamate/shared";

import type { Database } from "../../database/client.js";
import {
  authSessions,
  servicePrincipals,
  users,
  workspaceMembers,
  workspaces,
} from "../../database/schema.js";
import { hashPassword, verifyPassword } from "./password.js";

const serviceScopesSchema = z.array(z.string().min(1).max(128)).max(50);

const hashToken = (token: string): string =>
  createHash("sha256").update(token, "utf8").digest("hex");

const createOpaqueToken = (): string => randomBytes(32).toString("base64url");

export type AuthErrorCode =
  | "AUTHENTICATION_REQUIRED"
  | "FORBIDDEN"
  | "INVALID_CREDENTIALS";

export class AuthError extends Error {
  public constructor(
    public readonly code: AuthErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "AuthError";
  }
}

export interface UserPrincipal {
  kind: "user";
  userId: string;
  workspaceId: string;
  role: Extract<ParticipantRole, "admin" | "employee">;
  sessionId: string;
}

export interface ServicePrincipal {
  kind: "service";
  servicePrincipalId: string;
  workspaceId: string;
  scopes: string[];
}

export type AuthPrincipal = UserPrincipal | ServicePrincipal;

export class AuthService {
  public constructor(private readonly db: Database) {}

  public async provisionWorkspaceUser(input: {
    workspaceId: string;
    email: string;
    password: string;
    displayName: string;
    role: "admin" | "employee";
  }): Promise<string> {
    const userId = randomUUID();
    const passwordHash = await hashPassword(input.password);
    await this.db.transaction(async (transaction) => {
      await transaction.insert(users).values({
        id: userId,
        email: input.email.trim().toLowerCase(),
        passwordHash,
        displayName: input.displayName,
      }).run();
      await transaction.insert(workspaceMembers).values({
        workspaceId: input.workspaceId,
        userId,
        role: input.role,
      }).run();
    });
    return userId;
  }

  public async login(input: {
    workspaceId: string;
    email: string;
    password: string;
  }): Promise<{ token: string; principal: UserPrincipal; expiresAt: string }> {
    const row = await this.db
      .select({
        userId: users.id,
        passwordHash: users.passwordHash,
        role: workspaceMembers.role,
      })
      .from(users)
      .innerJoin(workspaceMembers, eq(workspaceMembers.userId, users.id))
      .innerJoin(workspaces, eq(workspaces.id, workspaceMembers.workspaceId))
      .where(
        and(
          eq(users.email, input.email.trim().toLowerCase()),
          eq(workspaces.id, input.workspaceId),
        ),
      )
      .get();

    if (!row || !(await verifyPassword(input.password, row.passwordHash))) {
      throw new AuthError("INVALID_CREDENTIALS", "Invalid email, password, or workspace");
    }

    const token = createOpaqueToken();
    const sessionId = randomUUID();
    const expiresAt = new Date(Date.now() + 8 * 60 * 60 * 1_000).toISOString();
    await this.db.insert(authSessions).values({
      id: sessionId,
      workspaceId: input.workspaceId,
      userId: row.userId,
      tokenHash: hashToken(token),
      expiresAt,
    }).run();

    return {
      token,
      expiresAt,
      principal: {
        kind: "user",
        userId: row.userId,
        workspaceId: input.workspaceId,
        role: row.role,
        sessionId,
      },
    };
  }

  public async issueServiceToken(input: {
    workspaceId: string;
    name: string;
    scopes: string[];
    lifetimeSeconds?: number;
  }): Promise<{ token: string; servicePrincipalId: string; expiresAt: string }> {
    const scopes = serviceScopesSchema.parse(input.scopes);
    const token = createOpaqueToken();
    const servicePrincipalId = randomUUID();
    const expiresAt = new Date(
      Date.now() + (input.lifetimeSeconds ?? 3_600) * 1_000,
    ).toISOString();
    await this.db.insert(servicePrincipals).values({
      id: servicePrincipalId,
      workspaceId: input.workspaceId,
      name: input.name,
      tokenHash: hashToken(token),
      scopesJson: JSON.stringify([...new Set(scopes)]),
      expiresAt,
    }).run();
    return { token, servicePrincipalId, expiresAt };
  }

  public async authenticateBearer(token: string): Promise<AuthPrincipal> {
    const tokenHash = hashToken(token);
    const now = new Date().toISOString();
    const session = await this.db
      .select({
        sessionId: authSessions.id,
        userId: authSessions.userId,
        workspaceId: authSessions.workspaceId,
        role: workspaceMembers.role,
        expiresAt: authSessions.expiresAt,
      })
      .from(authSessions)
      .innerJoin(
        workspaceMembers,
        and(
          eq(workspaceMembers.userId, authSessions.userId),
          eq(workspaceMembers.workspaceId, authSessions.workspaceId),
        ),
      )
      .where(and(eq(authSessions.tokenHash, tokenHash), isNull(authSessions.revokedAt)))
      .get();

    if (session && session.expiresAt > now) {
      return {
        kind: "user",
        sessionId: session.sessionId,
        userId: session.userId,
        workspaceId: session.workspaceId,
        role: session.role,
      };
    }

    const service = await this.db
      .select()
      .from(servicePrincipals)
      .where(
        and(
          eq(servicePrincipals.tokenHash, tokenHash),
          isNull(servicePrincipals.revokedAt),
        ),
      )
      .get();

    if (service && service.expiresAt > now) {
      return {
        kind: "service",
        servicePrincipalId: service.id,
        workspaceId: service.workspaceId,
        scopes: serviceScopesSchema.parse(JSON.parse(service.scopesJson)),
      };
    }

    throw new AuthError("AUTHENTICATION_REQUIRED", "Token is invalid or expired");
  }

  public async logout(token: string): Promise<void> {
    await this.db
      .update(authSessions)
      .set({ revokedAt: new Date().toISOString() })
      .where(eq(authSessions.tokenHash, hashToken(token)))
      .run();
  }

  public async revokeServicePrincipal(servicePrincipalId: string): Promise<void> {
    await this.db.update(servicePrincipals).set({ revokedAt: new Date().toISOString() })
      .where(eq(servicePrincipals.id, servicePrincipalId)).run();
  }
}

export const assertWorkspaceAccess = (
  principal: AuthPrincipal,
  workspaceId: string,
): void => {
  if (principal.workspaceId !== workspaceId) {
    throw new AuthError("FORBIDDEN", "Cross-workspace access denied");
  }
};

export function assertServiceScope(
  principal: AuthPrincipal,
  requiredScope: string,
): asserts principal is ServicePrincipal {
  if (principal.kind !== "service" || !principal.scopes.includes(requiredScope)) {
    throw new AuthError("FORBIDDEN", "Required service scope is missing");
  }
}
