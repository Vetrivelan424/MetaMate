import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";

import { agentBrowserActionSchema, type AgentBrowserAction, type BrowserCommand,
  type BrowserResult, type PageSnapshot } from "@metamate/shared";

import type { Database } from "../../database/client.js";
import { demoSessions } from "../../database/schema.js";
import { AuthError, AuthService, assertServiceScope } from "../auth/auth-service.js";
import { SessionError } from "../sessions/session-service.js";

export interface AgentWorkerGateway {
  execute(workspaceId: string, command: BrowserCommand): Promise<BrowserResult>;
  latestSnapshot(workspaceId: string, sessionId: string, workerId: string): PageSnapshot | undefined;
  requestSnapshot(workspaceId: string, sessionId: string, workerId: string): Promise<PageSnapshot>;
}

export class AgentBrowserService {
  constructor(private readonly db: Database, private readonly auth: AuthService,
    private readonly gateway: AgentWorkerGateway) {}

  private async session(sessionId: string, token: string) {
    const principal = await this.auth.authenticateBearer(token);
    assertServiceScope(principal, `agent:session:${sessionId}`);
    const session = await this.db.select().from(demoSessions).where(eq(demoSessions.id, sessionId)).get();
    if (!session || session.workspaceId !== principal.workspaceId) {
      throw new AuthError("FORBIDDEN", "Agent session scope mismatch");
    }
    if ((session.state !== "preparing" && session.state !== "live") || !session.workerId) {
      throw new SessionError("INVALID_STATE", "Demo session is not active");
    }
    return { workspaceId: session.workspaceId, workerId: session.workerId };
  }

  async snapshot(sessionId: string, token: string): Promise<PageSnapshot> {
    const session = await this.session(sessionId, token);
    return this.gateway.requestSnapshot(session.workspaceId, sessionId, session.workerId);
  }

  async execute(sessionId: string, token: string, rawAction: unknown): Promise<{
    result: BrowserResult; snapshot?: PageSnapshot;
  }> {
    const session = await this.session(sessionId, token);
    const action: AgentBrowserAction = agentBrowserActionSchema.parse(rawAction);
    const snapshot = this.gateway.latestSnapshot(session.workspaceId, sessionId, session.workerId);
    if (!snapshot || snapshot.snapshotId !== action.snapshotId) {
      throw new SessionError("INVALID_STATE", "Product snapshot changed; observe again");
    }
    if (action.action === "click" || action.action === "select") {
      const element = snapshot.discoveredElements.find((item) => item.id === action.elementId);
      if (!element || element.disabled || !element.allowedActions.includes(action.action)) {
        throw new AuthError("FORBIDDEN", "Element is not authorized for this action");
      }
      if (action.action === "select" && !element.safeOptions?.includes(action.value)) {
        throw new AuthError("FORBIDDEN", "Option is not authorized for this element");
      }
    }
    if (action.action === "navigate" && new URL(action.url).origin !== new URL(snapshot.pageUrl).origin) {
      throw new AuthError("FORBIDDEN", "Navigation outside the authorized product is denied");
    }
    const command = {
      ...action, sessionId, workerId: session.workerId, commandId: randomUUID(), timeoutMs: 15_000,
    } as BrowserCommand;
    const result = await this.gateway.execute(session.workspaceId, command);
    if (!result.success || !result.verified || !result.newSnapshotId) return { result };
    const deadline = Date.now() + 2_000;
    while (Date.now() < deadline) {
      const fresh = this.gateway.latestSnapshot(session.workspaceId, sessionId, session.workerId);
      if (fresh && fresh.snapshotId !== snapshot.snapshotId) return { result, snapshot: fresh };
      await new Promise((resolve) => { setTimeout(resolve, 50); });
    }
    return { result };
  }
}
