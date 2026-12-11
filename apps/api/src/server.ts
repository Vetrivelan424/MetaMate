import { mkdirSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, resolve } from "node:path";

import { createApp } from "./app.js";
import type { AgentWorkerGateway } from "./modules/agent/agent-browser-service.js";
import { loadApiConfig } from "./config/env.js";
import { createDatabase } from "./database/client.js";
import { runMigrations } from "./database/migrate.js";
import { seedFictionalWorkspace } from "./database/seed.js";
import { ExpertService } from "./modules/calendar/expert-service.js";
import { InvitationService } from "./modules/handover/invitation-service.js";
import { LiveKitRoomService, loadLiveKitConfig } from "./modules/livekit/room-service.js";
import { ProductService } from "./modules/products/product-service.js";
import { SessionService } from "./modules/sessions/session-service.js";
import { WorkerGateway } from "./realtime/worker-gateway.js";

const config = loadApiConfig(process.env);
const databasePath = config.databasePath === ":memory:" ? ":memory:" : resolve(config.databasePath);
if (databasePath !== ":memory:") {
  mkdirSync(dirname(databasePath), { recursive: true });
}
const database = createDatabase(databasePath);
await runMigrations(database.db);
await seedFictionalWorkspace(database.db);
const workerGatewayRef: { current?: WorkerGateway } = {};
const hasLiveKitConfiguration = ["LIVEKIT_URL", "LIVEKIT_API_KEY", "LIVEKIT_API_SECRET", "LIVEKIT_AGENT_NAME"]
  .every((name) => Boolean(process.env[name]));
const rooms = hasLiveKitConfiguration ? new LiveKitRoomService(loadLiveKitConfig(process.env)) : undefined;
const products = new ProductService(database.db);
const sessions = rooms ? new SessionService(database.db, products, rooms, {
  assignSession: (workspaceId, workerId, sessionId, productId, roomName) => {
    if (!workerGatewayRef.current) throw new Error("Worker gateway unavailable");
    workerGatewayRef.current.assignSession(workspaceId, workerId, sessionId, productId, roomName);
  },
}) : undefined;
const invitations = rooms ? new InvitationService(database.db, products, new ExpertService(database.db), rooms) : undefined;
const agentGateway: AgentWorkerGateway = {
  execute: (workspaceId, command) => {
    if (!workerGatewayRef.current) return Promise.reject(new Error("Worker gateway unavailable"));
    return workerGatewayRef.current.execute(workspaceId, command);
  },
  latestSnapshot: (workspaceId, sessionId, workerId) =>
    workerGatewayRef.current?.latestSnapshot(workspaceId, sessionId, workerId),
  requestSnapshot: (workspaceId, sessionId, workerId) => {
    if (!workerGatewayRef.current) return Promise.reject(new Error("Worker gateway unavailable"));
    return workerGatewayRef.current.requestSnapshot(workspaceId, sessionId, workerId);
  },
};
const { app, workers } = createApp(database.db, sessions, invitations, config.allowedOrigins, agentGateway);
const httpServer = createServer(app);
const workerGateway = new WorkerGateway(httpServer, workers, config.allowedOrigins);
workerGatewayRef.current = workerGateway;

httpServer.listen(config.port, () => {
  console.log(`MetaMate API listening on port ${String(config.port)}`);
});

const shutdown = (): void => {
  void workerGateway.close().then(() => {
    httpServer.close(() => {
    database.close();
    process.exit(0);
    });
  });
};

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
