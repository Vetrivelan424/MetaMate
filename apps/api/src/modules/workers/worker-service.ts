import { randomUUID } from "node:crypto";

import { and, eq, sql } from "drizzle-orm";

import type { WorkerPairingRequest, WorkerPairingResponse, WorkerState } from "@metamate/shared";

import type { Database } from "../../database/client.js";
import { browserWorkers, productDomains, products } from "../../database/schema.js";
import { AuthError, AuthService, assertServiceScope } from "../auth/auth-service.js";

export const WORKER_LEASE_MS = 20_000;

export class WorkerError extends Error {
  public constructor(public readonly code: "NOT_FOUND" | "INVALID_STATE" | "WORKER_UNAVAILABLE", message: string) {
    super(message);
    this.name = "WorkerError";
  }
}

export class WorkerService {
  public constructor(private readonly db: Database, private readonly auth: AuthService) {}

  public async pair(workspaceId: string, input: WorkerPairingRequest): Promise<WorkerPairingResponse> {
    const product = await this.db.select({ id: products.id }).from(products)
      .innerJoin(productDomains, eq(productDomains.productId, products.id))
      .where(and(
        eq(products.id, input.productId),
        eq(products.workspaceId, workspaceId),
        eq(productDomains.origin, input.authorizedOrigin),
      )).get();
    if (!product) throw new WorkerError("NOT_FOUND", "Authorized product origin not found");
    const issued = await this.auth.issueServiceToken({
      workspaceId,
      name: `worker:${input.productId}`,
      scopes: ["worker:connect"],
      lifetimeSeconds: 3_600,
    });
    const workerId = randomUUID();
    await this.db.insert(browserWorkers).values({
      id: workerId,
      workspaceId,
      productId: input.productId,
      authorizedOrigin: input.authorizedOrigin,
      servicePrincipalId: issued.servicePrincipalId,
    }).run();
    return { workerId, workspaceId, ...input, token: issued.token, expiresAt: issued.expiresAt };
  }

  public async authenticate(token: string, workerId: string, workspaceId: string) {
    const principal = await this.auth.authenticateBearer(token);
    assertServiceScope(principal, "worker:connect");
    if (principal.workspaceId !== workspaceId) {
      throw new AuthError("FORBIDDEN", "Worker workspace mismatch");
    }
    const worker = await this.db.select().from(browserWorkers).where(and(
      eq(browserWorkers.id, workerId),
      eq(browserWorkers.workspaceId, workspaceId),
      eq(browserWorkers.servicePrincipalId, principal.servicePrincipalId),
    )).get();
    if (!worker) throw new AuthError("FORBIDDEN", "Worker credential mismatch");
    return worker;
  }

  public async heartbeat(workerId: string, state: WorkerState): Promise<string> {
    const now = new Date();
    const leaseExpiresAt = new Date(now.getTime() + WORKER_LEASE_MS).toISOString();
    await this.db.update(browserWorkers).set({
      state: state === "idle" || state === "ready"
        ? sql`CASE WHEN ${browserWorkers.state} IN ('reserved', 'busy', 'resetting') THEN ${browserWorkers.state} ELSE ${state} END`
        : state,
      lastHeartbeatAt: now.toISOString(),
      leaseExpiresAt,
    }).where(eq(browserWorkers.id, workerId)).run();
    return leaseExpiresAt;
  }

  public async offline(workerId: string): Promise<void> {
    await this.db.update(browserWorkers).set({ state: "offline", leaseExpiresAt: null })
      .where(eq(browserWorkers.id, workerId)).run();
  }
}
