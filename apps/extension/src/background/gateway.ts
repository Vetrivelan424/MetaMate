import {
  apiToWorkerEventSchema,
  authorizedOriginSchema,
  browserResultSchema,
  identifierSchema,
  pageSnapshotSchema,
  type BrowserCommand,
  type BrowserResult,
  type PageSnapshot,
} from "@metamate/shared";
import { io, type Socket } from "socket.io-client";
import { z } from "zod";

import { armCapture, stopCapture } from "./capture.js";
import { verifiedLogiFlowLogin } from "./login.js";

const gatewayConfigSchema = z.strictObject({
  apiUrl: z.url().refine((value) => {
    const url = new URL(value);
    return url.origin === value && (url.protocol === "https:" ||
      (url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname)));
  }),
  authorizedOrigin: authorizedOriginSchema,
  tabId: z.number().int().positive(),
  workspaceId: identifierSchema,
  productId: identifierSchema,
  workerId: identifierSchema,
  token: z.string().min(20).max(8_192),
  livekitUrl: z.url().refine((value) => value.startsWith("wss://") || value.startsWith("ws://")),
});

type GatewayConfig = z.infer<typeof gatewayConfigSchema>;
type Executor = (command: BrowserCommand) => Promise<BrowserResult>;

let socket: Socket | undefined;
let heartbeatTimer: ReturnType<typeof setInterval> | undefined;
let assignedSessionId: string | undefined;
const seenEvents = new Set<string>();

function event(type: "worker:register" | "worker:heartbeat" | "browser:result" | "product:snapshot", config: GatewayConfig,
  payload: unknown, sessionId?: string) {
  return { type, eventId: crypto.randomUUID(), timestamp: new Date().toISOString(),
    workspaceId: config.workspaceId, ...(sessionId ? { sessionId } : {}), payload };
}

async function state(value: string): Promise<void> {
  await chrome.storage.session.set({ gatewayState: value });
}

function disconnect(): void {
  if (heartbeatTimer) clearInterval(heartbeatTimer);
  heartbeatTimer = undefined;
  socket?.disconnect();
  socket = undefined;
  assignedSessionId = undefined;
  seenEvents.clear();
}

async function authorizedTab(config: GatewayConfig): Promise<boolean> {
  return verifiedLogiFlowLogin(config.tabId, config.authorizedOrigin);
}

async function sendSnapshot(config: GatewayConfig, connected: Socket): Promise<PageSnapshot> {
  if (!assignedSessionId || !await authorizedTab(config)) throw new Error("Authorized session tab unavailable");
  const response: { ok?: boolean; snapshot?: unknown } = await chrome.tabs.sendMessage(config.tabId,
    { type: "metamate:observe" });
  if (!response.ok) throw new Error("Product snapshot unavailable");
  const snapshot = pageSnapshotSchema.parse(response.snapshot);
  if (snapshot.sessionId !== assignedSessionId || snapshot.workerId !== config.workerId ||
    snapshot.productId !== config.productId || new URL(snapshot.pageUrl).origin !== config.authorizedOrigin) {
    throw new Error("Product snapshot scope mismatch");
  }
  const ack = await connected.timeout(5_000).emitWithAck("product:snapshot", event("product:snapshot", config,
    snapshot, assignedSessionId)) as { ok?: boolean };
  if (!ack.ok) throw new Error("Product snapshot rejected by gateway");
  return snapshot;
}

async function register(config: GatewayConfig, connected: Socket): Promise<void> {
  if (!await authorizedTab(config)) { await state("Product tab unavailable or sensitive"); return; }
  const ack = await connected.timeout(5_000).emitWithAck("worker:register", event("worker:register", config,
    { workerId: config.workerId, productId: config.productId, state: "ready" })) as { ok?: boolean };
  if (!ack.ok) throw new Error("Worker registration rejected");
  await state("Connected and ready; waiting for an assigned session");
}

async function assigned(config: GatewayConfig, raw: unknown): Promise<void> {
  const parsed = apiToWorkerEventSchema.safeParse(raw);
  if (!parsed.success || parsed.data.type !== "session:assigned") return;
  const assignment = parsed.data;
  if (assignment.workspaceId !== config.workspaceId || assignment.payload.workerId !== config.workerId ||
    assignment.payload.productId !== config.productId || seenEvents.has(assignment.eventId) ||
    assignedSessionId && assignedSessionId !== assignment.sessionId || !await authorizedTab(config)) return;
  const response = await fetch(`${config.apiUrl}/api/v1/sessions/${assignment.sessionId}/token`, {
    method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${config.token}` },
    body: JSON.stringify({ role: "worker", workspaceId: config.workspaceId, workerId: config.workerId }),
  });
  if (!response.ok) throw new Error("Assigned worker meeting token unavailable");
  const body = await response.json() as { success?: boolean; data?: { token?: string } };
  if (!body.success || !body.data?.token) throw new Error("Invalid worker meeting token response");
  await chrome.storage.local.set({ observationScope: {
    tabId: config.tabId, authorizedOrigin: config.authorizedOrigin,
    sessionId: assignment.sessionId, productId: config.productId, workerId: config.workerId,
  } });
  await armCapture({
    tabId: config.tabId, authorizedOrigin: config.authorizedOrigin,
    sessionId: assignment.sessionId, workerId: config.workerId,
    livekitUrl: config.livekitUrl, workerToken: body.data.token,
  });
  assignedSessionId = assignment.sessionId;
  seenEvents.add(assignment.eventId);
  if (!socket) throw new Error("Worker socket unavailable");
  await sendSnapshot(config, socket);
  await state("Assigned and armed; click MetaMate on the product tab to share");
}

async function execute(config: GatewayConfig, executor: Executor, raw: unknown): Promise<void> {
  const parsed = apiToWorkerEventSchema.safeParse(raw);
  if (!parsed.success || parsed.data.type !== "browser:execute" || !socket?.connected) return;
  const command = parsed.data.payload;
  if (parsed.data.workspaceId !== config.workspaceId || parsed.data.sessionId !== assignedSessionId ||
    command.sessionId !== assignedSessionId || command.workerId !== config.workerId ||
    seenEvents.has(parsed.data.eventId) || !await authorizedTab(config)) return;
  seenEvents.add(parsed.data.eventId);
  const result = browserResultSchema.parse(await executor(command));
  await socket.timeout(5_000).emitWithAck("browser:result", event("browser:result", config,
    result, assignedSessionId));
  await sendSnapshot(config, socket);
}

function connect(config: GatewayConfig, executor: Executor): void {
  disconnect();
  const current = io(config.apiUrl, {
    auth: { token: config.token, workerId: config.workerId, workspaceId: config.workspaceId },
    transports: ["websocket"], reconnection: true, reconnectionDelayMax: 5_000,
  });
  socket = current;
  current.on("connect", () => {
    void register(config, current).catch(() => { void state("Worker registration failed"); current.disconnect(); });
    heartbeatTimer = setInterval(() => {
      if (!current.connected) return;
      void current.timeout(5_000).emitWithAck("worker:heartbeat", event("worker:heartbeat", config,
        { workerId: config.workerId, state: assignedSessionId ? "reserved" : "ready" }))
        .catch(() => { void state("Worker heartbeat failed"); });
    }, 5_000);
  });
  current.on("connect_error", () => { void state("Worker connection rejected or unavailable"); });
  current.on("disconnect", () => {
    if (heartbeatTimer) clearInterval(heartbeatTimer);
    heartbeatTimer = undefined;
    assignedSessionId = undefined;
    void stopCapture("Worker gateway disconnected");
    void chrome.storage.local.remove("observationScope");
    void state("Worker disconnected; check API and pairing token");
  });
  current.on("session:assigned", (raw: unknown) => {
    void assigned(config, raw).catch(() => { void state("Unable to arm assigned session"); });
  });
  current.on("browser:execute", (raw: unknown) => {
    void execute(config, executor, raw).catch(() => { void state("Browser command failed"); });
  });
  current.on("product:observe", (raw: unknown) => {
    void (async () => {
      const parsed = apiToWorkerEventSchema.safeParse(raw);
      if (!parsed.success || parsed.data.type !== "product:observe" ||
        parsed.data.workspaceId !== config.workspaceId || parsed.data.sessionId !== assignedSessionId ||
        parsed.data.payload.workerId !== config.workerId || seenEvents.has(parsed.data.eventId)) return;
      seenEvents.add(parsed.data.eventId);
      await sendSnapshot(config, current);
    })().catch(() => { void state("Product observation failed"); });
  });
}

export function installWorkerGateway(executor: Executor): void {
  chrome.runtime.onMessage.addListener((message: unknown, sender, sendResponse) => {
    if (sender.id !== chrome.runtime.id || sender.url !== chrome.runtime.getURL("setup.html") ||
      typeof message !== "object" || message === null || !("type" in message)) return false;
    if (message.type === "metamate:gateway-stop") {
      disconnect();
      void Promise.all([
        chrome.storage.session.remove("gatewayConfiguration"),
        chrome.storage.local.remove("observationScope"),
        stopCapture("Worker disconnected by operator"),
      ]).then(() => state("Worker disconnected by operator"))
        .then(() => { sendResponse({ ok: true }); });
      return true;
    }
    if (message.type !== "metamate:gateway-configure" || !("configuration" in message)) return false;
    const parsed = gatewayConfigSchema.safeParse(message.configuration);
    if (!parsed.success) { sendResponse({ ok: false, code: "INVALID_CONFIGURATION" }); return false; }
    void chrome.storage.session.set({ gatewayConfiguration: parsed.data }).then(() => { connect(parsed.data, executor); })
      .then(() => { sendResponse({ ok: true }); })
      .catch(() => { sendResponse({ ok: false, code: "CONNECTION_FAILED" }); });
    return true;
  });
  void chrome.storage.session.get("gatewayConfiguration").then((stored) => {
    const parsed = gatewayConfigSchema.safeParse(stored.gatewayConfiguration);
    if (parsed.success) connect(parsed.data, executor);
  }).catch(() => { void state("Worker setup required"); });
}
