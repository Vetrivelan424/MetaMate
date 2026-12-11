import { randomUUID } from "node:crypto";
import type { Server as HttpServer } from "node:http";

import { Server, type Socket } from "socket.io";
import { z } from "zod";

import { apiToWorkerEventSchema, browserCommandSchema, workerToApiEventSchema } from "@metamate/shared";
import type { BrowserCommand, BrowserResult, PageSnapshot, WorkerToApiEvent } from "@metamate/shared";

import { WORKER_LEASE_MS, WorkerService } from "../modules/workers/worker-service.js";

const handshakeSchema = z.strictObject({
  token: z.string().min(1),
  workerId: z.string().min(1),
  workspaceId: z.string().min(1),
});

type Ack = (reply: { ok: true; leaseExpiresAt?: string } | { ok: false; code: string }) => void;

interface Connection {
  socket: Socket;
  workspaceId: string;
  productId: string;
  authorizedOrigin: string;
  token: string;
  leaseExpiresAt: number;
  connectedAt: number;
  sessionId?: string;
  seenEventIds: Set<string>;
}

interface PendingCommand {
  workspaceId: string;
  workerId: string;
  sessionId: string;
  socketId: string;
  timeout: ReturnType<typeof setTimeout>;
  resolve: (result: BrowserResult) => void;
  reject: (error: Error) => void;
}

interface PendingSnapshot {
  promise: Promise<PageSnapshot>;
  resolve: (snapshot: PageSnapshot) => void;
  reject: (error: Error) => void;
  timeout: ReturnType<typeof setTimeout>;
}

export class WorkerGateway {
  private readonly io: Server;
  private readonly connections = new Map<string, Connection>();
  private readonly pending = new Map<string, PendingCommand>();
  private readonly issuedCommandIds = new Set<string>();
  private readonly snapshots = new Map<string, PageSnapshot>();
  private readonly pendingSnapshots = new Map<string, PendingSnapshot>();
  private readonly leaseTimer: ReturnType<typeof setInterval>;

  public constructor(httpServer: HttpServer, private readonly workers: WorkerService, allowedOrigins: string[]) {
    this.io = new Server(httpServer, { cors: { origin: allowedOrigins }, maxHttpBufferSize: 64 * 1024 });
    this.io.use((socket, next) => {
      void (async () => {
        const handshake = handshakeSchema.parse(socket.handshake.auth);
        const worker = await this.workers.authenticate(handshake.token, handshake.workerId, handshake.workspaceId);
        if (this.connections.has(handshake.workerId)) throw new Error("Worker already connected");
        (socket.data as { workerIdentity?: unknown }).workerIdentity = {
          handshake, productId: worker.productId, authorizedOrigin: worker.authorizedOrigin,
        };
        next();
      })().catch(() => { next(new Error("Worker authentication failed")); });
    });
    this.io.on("connection", (socket) => {
      const identity = z.strictObject({ handshake: handshakeSchema, productId: z.string(), authorizedOrigin: z.url() })
        .parse((socket.data as { workerIdentity?: unknown }).workerIdentity);
      this.connect(socket, identity.handshake, identity.productId, identity.authorizedOrigin);
    });
    this.leaseTimer = setInterval(() => { void this.expireLeases(); }, 5_000);
    this.leaseTimer.unref();
  }

  private connect(socket: Socket, identity: z.infer<typeof handshakeSchema>, productId: string,
    authorizedOrigin: string): void {
      if (this.connections.has(identity.workerId)) {
        socket.disconnect(true);
        return;
      }
      const connection: Connection = {
        socket,
        workspaceId: identity.workspaceId,
        productId,
        authorizedOrigin,
        token: identity.token,
        leaseExpiresAt: 0,
        connectedAt: Date.now(),
        seenEventIds: new Set(),
      };
      this.connections.set(identity.workerId, connection);
      socket.on("worker:register", (raw: unknown, ack?: Ack) => {
        void this.receive(identity.workerId, "worker:register", raw, ack);
      });
      socket.on("worker:heartbeat", (raw: unknown, ack?: Ack) => {
        void this.receive(identity.workerId, "worker:heartbeat", raw, ack);
      });
      socket.on("browser:result", (raw: unknown, ack?: Ack) => {
        void this.receive(identity.workerId, "browser:result", raw, ack);
      });
      socket.on("product:snapshot", (raw: unknown, ack?: Ack) => {
        void this.receive(identity.workerId, "product:snapshot", raw, ack);
      });
      socket.on("disconnect", () => { void this.disconnect(identity.workerId, socket.id); });
  }

  private async receive(workerId: string, eventName: string, raw: unknown, ack?: Ack): Promise<void> {
    const connection = this.connections.get(workerId);
    if (!connection?.socket.connected) return;
    try {
      const event = workerToApiEventSchema.parse(raw);
      if (event.type !== eventName || event.workspaceId !== connection.workspaceId) throw new Error("Event scope mismatch");
      if (connection.seenEventIds.has(event.eventId)) throw new Error("Duplicate event");
      if (event.type === "worker:register") {
        if (event.payload.workerId !== workerId || event.payload.productId !== connection.productId) throw new Error("Worker mismatch");
        await this.refresh(workerId, connection, event.payload.state);
      } else if (event.type === "worker:heartbeat") {
        if (event.payload.workerId !== workerId) throw new Error("Worker mismatch");
        await this.refresh(workerId, connection, event.payload.state);
      } else if (event.type === "browser:result") {
        this.acceptResult(connection, event);
      } else if (event.type === "product:snapshot") {
        const snapshot = event.payload;
        if (!connection.sessionId || event.sessionId !== connection.sessionId ||
          snapshot.sessionId !== connection.sessionId || snapshot.workerId !== workerId ||
          snapshot.productId !== connection.productId ||
          new URL(snapshot.pageUrl).origin !== connection.authorizedOrigin ||
          connection.leaseExpiresAt <= Date.now()) throw new Error("Snapshot scope mismatch");
        this.snapshots.set(workerId, snapshot);
        const pending = this.pendingSnapshots.get(workerId);
        if (pending) {
          clearTimeout(pending.timeout);
          this.pendingSnapshots.delete(workerId);
          pending.resolve(snapshot);
        }
      } else {
        throw new Error("Event not supported yet");
      }
      connection.seenEventIds.add(event.eventId);
      if (connection.seenEventIds.size > 1_000) connection.seenEventIds.clear();
      ack?.({ ok: true, ...(connection.leaseExpiresAt > 0 ? { leaseExpiresAt: new Date(connection.leaseExpiresAt).toISOString() } : {}) });
    } catch {
      ack?.({ ok: false, code: "FORBIDDEN" });
    }
  }

  private async refresh(workerId: string, connection: Connection, state: "idle" | "reserved" | "authenticating" | "ready" | "busy" | "resetting" | "offline" | "error"): Promise<void> {
    await this.workers.authenticate(connection.token, workerId, connection.workspaceId);
    if (state === "offline") throw new Error("Offline worker cannot heartbeat");
    const expiresAt = await this.workers.heartbeat(workerId, state);
    connection.leaseExpiresAt = Date.parse(expiresAt);
  }

  private acceptResult(connection: Connection, event: Extract<WorkerToApiEvent, { type: "browser:result" }>): void {
    const result = event.payload;
    const pending = this.pending.get(result.commandId);
    if (!pending || !connection.sessionId || event.sessionId !== connection.sessionId ||
        result.sessionId !== pending.sessionId || result.workerId !== pending.workerId ||
        pending.workspaceId !== connection.workspaceId || pending.socketId !== connection.socket.id ||
        connection.leaseExpiresAt <= Date.now()) throw new Error("Unmatched browser result");
    clearTimeout(pending.timeout);
    this.pending.delete(result.commandId);
    pending.resolve(result);
  }

  public assignSession(workspaceId: string, workerId: string, sessionId: string, productId: string, roomName: string): void {
    const connection = this.connections.get(workerId);
    if (!connection || connection.workspaceId !== workspaceId || connection.productId !== productId || connection.leaseExpiresAt <= Date.now()) {
      throw new Error("Worker unavailable");
    }
    if (connection.sessionId && connection.sessionId !== sessionId) throw new Error("Worker already assigned");
    connection.sessionId = sessionId;
    connection.socket.emit("session:assigned", apiToWorkerEventSchema.parse({
      type: "session:assigned", eventId: randomUUID(), timestamp: new Date().toISOString(),
      workspaceId, sessionId, payload: { workerId, productId, roomName },
    }));
  }

  public execute(workspaceId: string, rawCommand: BrowserCommand): Promise<BrowserResult> {
    const command = browserCommandSchema.parse(rawCommand);
    const connection = this.connections.get(command.workerId);
    if (!connection || connection.workspaceId !== workspaceId || connection.sessionId !== command.sessionId ||
        connection.leaseExpiresAt <= Date.now() || this.issuedCommandIds.has(command.commandId)) {
      return Promise.reject(new Error("Worker or command scope unavailable"));
    }
    this.issuedCommandIds.add(command.commandId);
    return new Promise<BrowserResult>((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.pending.delete(command.commandId);
        reject(new Error("Browser command timed out"));
      }, command.timeoutMs);
      this.pending.set(command.commandId, {
        workspaceId, workerId: command.workerId, sessionId: command.sessionId,
        socketId: connection.socket.id, timeout, resolve, reject,
      });
      connection.socket.emit("browser:execute", apiToWorkerEventSchema.parse({
        type: "browser:execute", eventId: randomUUID(), timestamp: new Date().toISOString(),
        workspaceId, sessionId: command.sessionId, payload: command,
      }));
    });
  }

  public latestSnapshot(workspaceId: string, sessionId: string, workerId: string): PageSnapshot | undefined {
    const connection = this.connections.get(workerId);
    const snapshot = this.snapshots.get(workerId);
    if (!connection || connection.workspaceId !== workspaceId || connection.sessionId !== sessionId ||
      connection.leaseExpiresAt <= Date.now() || snapshot?.sessionId !== sessionId) return undefined;
    return snapshot;
  }

  public requestSnapshot(workspaceId: string, sessionId: string, workerId: string): Promise<PageSnapshot> {
    const connection = this.connections.get(workerId);
    if (!connection || connection.workspaceId !== workspaceId || connection.sessionId !== sessionId ||
      connection.leaseExpiresAt <= Date.now()) return Promise.reject(new Error("Worker scope unavailable"));
    const existing = this.pendingSnapshots.get(workerId);
    if (existing) return existing.promise;
    let resolveSnapshot!: (snapshot: PageSnapshot) => void;
    let rejectSnapshot!: (error: Error) => void;
    const promise = new Promise<PageSnapshot>((resolve, reject) => {
      resolveSnapshot = resolve;
      rejectSnapshot = reject;
    });
    const timeout = setTimeout(() => {
      this.pendingSnapshots.delete(workerId);
      rejectSnapshot(new Error("Product observation timed out"));
    }, 8_000);
    this.pendingSnapshots.set(workerId, { promise, resolve: resolveSnapshot, reject: rejectSnapshot, timeout });
    connection.socket.emit("product:observe", apiToWorkerEventSchema.parse({
      type: "product:observe", eventId: randomUUID(), timestamp: new Date().toISOString(),
      workspaceId, sessionId, payload: { workerId },
    }));
    return promise;
  }

  private async disconnect(workerId: string, socketId: string): Promise<void> {
    const connection = this.connections.get(workerId);
    if (!connection || connection.socket.id !== socketId) return;
    this.snapshots.delete(workerId);
    const pendingSnapshot = this.pendingSnapshots.get(workerId);
    if (pendingSnapshot) {
      clearTimeout(pendingSnapshot.timeout);
      this.pendingSnapshots.delete(workerId);
      pendingSnapshot.reject(new Error("Worker disconnected before observation"));
    }
    this.connections.delete(workerId);
    for (const [commandId, pending] of this.pending) {
      if (pending.workerId === workerId) {
        clearTimeout(pending.timeout);
        this.pending.delete(commandId);
        pending.reject(new Error("Worker disconnected"));
      }
    }
    await this.workers.offline(workerId);
  }

  private async expireLeases(): Promise<void> {
    for (const [workerId, connection] of this.connections) {
      if ((connection.leaseExpiresAt || connection.connectedAt + WORKER_LEASE_MS) <= Date.now()) {
        connection.socket.disconnect(true);
        await this.disconnect(workerId, connection.socket.id);
      }
    }
  }

  public async close(): Promise<void> {
    clearInterval(this.leaseTimer);
    for (const [workerId, connection] of this.connections) {
      connection.socket.disconnect(true);
      await this.disconnect(workerId, connection.socket.id);
    }
    await this.io.close();
  }
}
