import { createHash, randomBytes, randomUUID } from "node:crypto";

import { and, eq, isNull } from "drizzle-orm";

import type { ProductReadiness, ProductRegistration } from "@metamate/shared";

import type { Database } from "../../database/client.js";
import { browserWorkers, demoLinks, productDomains, products } from "../../database/schema.js";

export class ProductError extends Error {
  public constructor(public readonly code: "NOT_FOUND", message: string) {
    super(message);
    this.name = "ProductError";
  }
}

const hashSlug = (slug: string): string => createHash("sha256").update(slug).digest("hex");

export class ProductService {
  public constructor(private readonly db: Database) {}

  public async register(workspaceId: string, input: ProductRegistration) {
    const productId = randomUUID();
    const domainId = randomUUID();
    await this.db.transaction(async (transaction) => {
      await transaction.insert(products).values({ id: productId, workspaceId, name: input.name }).run();
      await transaction.insert(productDomains).values({
        id: domainId, productId, origin: input.authorizedOrigin,
      }).run();
    });
    return { id: productId, workspaceId, name: input.name, authorizedOrigin: input.authorizedOrigin };
  }

  public async get(workspaceId: string, productId: string) {
    const product = await this.db.select({
      id: products.id,
      workspaceId: products.workspaceId,
      name: products.name,
      authorizedOrigin: productDomains.origin,
    }).from(products).innerJoin(productDomains, eq(productDomains.productId, products.id))
      .where(and(eq(products.id, productId), eq(products.workspaceId, workspaceId))).get();
    if (!product) throw new ProductError("NOT_FOUND", "Product not found");
    return product;
  }

  public async readiness(workspaceId: string, productId: string): Promise<ProductReadiness> {
    const product = await this.get(workspaceId, productId);
    const workers = await this.db.select({
      state: browserWorkers.state,
      leaseExpiresAt: browserWorkers.leaseExpiresAt,
    }).from(browserWorkers).where(and(
      eq(browserWorkers.workspaceId, workspaceId),
      eq(browserWorkers.productId, productId),
      eq(browserWorkers.authorizedOrigin, product.authorizedOrigin),
    )).all();
    const now = Date.now();
    const workerOnline = workers.some((worker) => worker.leaseExpiresAt !== null && Date.parse(worker.leaseExpiresAt) > now);
    const workerReady = workers.some((worker) => worker.state === "ready" && worker.leaseExpiresAt !== null && Date.parse(worker.leaseExpiresAt) > now);
    const reasons: string[] = [];
    if (workers.length === 0) reasons.push("No paired worker");
    else if (!workerOnline) reasons.push("Worker offline");
    else if (!workerReady) reasons.push("Worker not ready");
    reasons.push("Agent worker presence not verified");
    reasons.push("Live capture not verified");
    return {
      productId, hasPairedWorker: workers.length > 0, workerOnline, workerReady,
      agentReady: false, captureReady: false, canStart: false, reasons,
    };
  }

  public async createLink(workspaceId: string, productId: string) {
    await this.get(workspaceId, productId);
    const id = randomUUID();
    const slug = randomBytes(32).toString("base64url");
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1_000).toISOString();
    await this.db.insert(demoLinks).values({
      id, workspaceId, productId, slugHash: hashSlug(slug), expiresAt,
    }).run();
    return { id, productId, slug, expiresAt };
  }

  public async getActiveLink(slug: string) {
    if (slug.length !== 43 || !/^[A-Za-z0-9_-]+$/.test(slug)) {
      throw new ProductError("NOT_FOUND", "Demo link not found");
    }
    const link = await this.db.select().from(demoLinks).where(and(
      eq(demoLinks.slugHash, hashSlug(slug)), isNull(demoLinks.revokedAt),
    )).get();
    if (!link || link.expiresAt <= new Date().toISOString()) {
      throw new ProductError("NOT_FOUND", "Demo link not found");
    }
    return link;
  }

  public async resolveLink(slug: string) {
    const link = await this.getActiveLink(slug);
    const product = await this.get(link.workspaceId, link.productId);
    return {
      productId: product.id,
      productName: product.name,
      authorizedOrigin: product.authorizedOrigin,
      expiresAt: link.expiresAt,
      readiness: await this.readiness(link.workspaceId, link.productId),
    };
  }

  public async revokeLink(workspaceId: string, linkId: string): Promise<void> {
    const link = await this.db.select({ id: demoLinks.id }).from(demoLinks).where(and(
      eq(demoLinks.id, linkId), eq(demoLinks.workspaceId, workspaceId),
    )).get();
    if (!link) throw new ProductError("NOT_FOUND", "Demo link not found");
    await this.db.update(demoLinks).set({ revokedAt: new Date().toISOString() })
      .where(and(eq(demoLinks.id, linkId), eq(demoLinks.workspaceId, workspaceId))).run();
  }
}
