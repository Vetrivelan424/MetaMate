import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createServer as createPortServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { TrackSource } from "@livekit/protocol";
import { eq } from "drizzle-orm";
import { LiveKitAPI } from "livekit-server-sdk";
import { chromium } from "playwright-core";
import { pageSnapshotSchema, registeredProductSchema, workerPairingResponseSchema } from "@metamate/shared";

import { createApp } from "../src/app.js";
import { createDatabase } from "../src/database/client.js";
import { runMigrations } from "../src/database/migrate.js";
import { FICTIONAL_EMPLOYEE_ID, FICTIONAL_WORKSPACE_ID, seedFictionalWorkspace } from "../src/database/seed.js";
import { employees } from "../src/database/schema.js";
import { ExpertService } from "../src/modules/calendar/expert-service.js";
import { InvitationService } from "../src/modules/handover/invitation-service.js";
import { LiveKitRoomService, loadLiveKitConfig } from "../src/modules/livekit/room-service.js";
import { ProductService } from "../src/modules/products/product-service.js";
import { SessionService } from "../src/modules/sessions/session-service.js";
import { WorkerGateway } from "../src/realtime/worker-gateway.js";

async function freePort(): Promise<number> {
  const server = createPortServer();
  await new Promise<void>((resolve) => { server.listen(0, "127.0.0.1", resolve); });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("No local port available");
  await new Promise<void>((resolve) => { server.close(() => { resolve(); }); });
  return address.port;
}

async function waitForHttp(url: string): Promise<void> {
  for (let attempt = 0; attempt < 150; attempt += 1) {
    try { if ((await fetch(url, { signal: AbortSignal.timeout(500) })).ok) return; }
    catch { /* local service is starting */ }
    await new Promise<void>((resolve) => { setTimeout(resolve, 200); });
  }
  throw new Error(`Local service did not start: ${url}`);
}

async function waitFor(check: () => Promise<boolean>, label: string, timeoutMs = 20_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await check()) return;
    await new Promise<void>((resolve) => { setTimeout(resolve, 200); });
  }
  throw new Error(`Timed out waiting for ${label}`);
}

const config = loadLiveKitConfig(process.env);
const rooms = new LiveKitRoomService(config);
const livekit = new LiveKitAPI({ host: config.LIVEKIT_URL, apiKey: config.LIVEKIT_API_KEY,
  secret: config.LIVEKIT_API_SECRET, requestTimeout: 10 });
const productPort = await freePort();
const webPort = await freePort();
const apiPort = await freePort();
const productOrigin = `http://127.0.0.1:${String(productPort)}`;
const webOrigin = `http://127.0.0.1:${String(webPort)}`;
const apiUrl = `http://127.0.0.1:${String(apiPort)}`;
const profile = await mkdtemp(join(tmpdir(), "metamate-g1-live-"));
const extensionPath = fileURLToPath(new URL("../../extension/dist/", import.meta.url));
const productPath = fileURLToPath(new URL("../../demo-product/dist/server.js", import.meta.url));
const agentPath = fileURLToPath(new URL("../../agent/dist/server.js", import.meta.url));
const vitePath = fileURLToPath(new URL("../../web/node_modules/vite/bin/vite.js", import.meta.url));
const email = "g1-operator@example.test";
const password = randomBytes(24).toString("hex");
const spokenSmoke = process.argv.includes("--agent-spoken-smoke");
// Operator mode: a person speaks an unscripted request through the real local microphone and hears the reply.
const humanVoice = process.argv.includes("--agent-human-voice");
const spokenAudioFile = process.env.METAMATE_TEST_AUDIO_WAV ?? "";
if (spokenSmoke && !spokenAudioFile) throw new Error("METAMATE_TEST_AUDIO_WAV is required for synthetic spoken smoke");
const productProcess = spawn(process.execPath, [productPath], {
  env: { ...process.env, NODE_ENV: "test", LOGIFLOW_PORT: String(productPort),
    LOGIFLOW_DATABASE_URL: "file::memory:", LOGIFLOW_DEMO_EMAIL: email, LOGIFLOW_DEMO_PASSWORD: password },
  stdio: "ignore",
});
// This isolated test uses a separate port and may run alongside the operator's dev server.
// Transport checks inject their room connection directly and need no web API calls.
// Use built assets there to avoid a second optimizer competing with the operator's dev server.
const previewMode = process.argv.includes("--transport-only") ? ["preview"] : ["dev", "--bypass-lock"];
const preview = spawn(process.execPath, [vitePath, ...previewMode, "--host", "127.0.0.1", "--port", String(webPort), "--strictPort"], {
  cwd: fileURLToPath(new URL("../../web/", import.meta.url)), stdio: "ignore",
  env: { ...process.env, VITE_API_URL: apiUrl, VITE_LIVEKIT_URL: config.LIVEKIT_URL },
});
const database = createDatabase(":memory:");
let gateway: WorkerGateway | undefined;
let httpServer: ReturnType<typeof createServer> | undefined;
let workerBrowser: Awaited<ReturnType<typeof chromium.launchPersistentContext>> | undefined;
let viewerBrowser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
let expertBrowser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
let roomName: string | undefined;
let agentProcess: ReturnType<typeof spawn> | undefined;
let agentLog = "";
let agentFullLog = "";
let agentToken: string | undefined;

try {
  await runMigrations(database.db);
  await seedFictionalWorkspace(database.db);
  await Promise.all([waitForHttp(`${productOrigin}/health`), waitForHttp(webOrigin)]);
  const products = new ProductService(database.db);
  const product = await products.register(FICTIONAL_WORKSPACE_ID, {
    name: "G1 fictional LogiFlow", authorizedOrigin: productOrigin,
  });
  const link = await products.createLink(FICTIONAL_WORKSPACE_ID, product.id);
  const gatewayRef: { current?: WorkerGateway } = {};
  const sessionRooms: Pick<LiveKitRoomService, "createRoom" | "deleteRoom" | "dispatchAgent" | "participantToken"> = {
    createRoom: (sessionId) => rooms.createRoom(sessionId),
    deleteRoom: (name) => rooms.deleteRoom(name),
    dispatchAgent: (name, sessionId, token) => {
      agentToken = token;
      return rooms.dispatchAgent(name, sessionId, token);
    },
    participantToken: (name, role, participantId) => rooms.participantToken(name, role, participantId),
  };
  const sessions = new SessionService(database.db, products, sessionRooms, {
    assignSession: (workspaceId, workerId, sessionId, productId, assignedRoom) => {
      if (!gatewayRef.current) throw new Error("Worker gateway not ready");
      gatewayRef.current.assignSession(workspaceId, workerId, sessionId, productId, assignedRoom);
    },
  });
  const invitations = new InvitationService(database.db, products, new ExpertService(database.db), rooms);
  const api = createApp(database.db, sessions, invitations, [webOrigin], {
    execute: (workspaceId, command) => {
      if (!gatewayRef.current) return Promise.reject(new Error("Worker gateway not ready"));
      return gatewayRef.current.execute(workspaceId, command);
    },
    latestSnapshot: (workspaceId, sessionId, workerId) =>
      gatewayRef.current?.latestSnapshot(workspaceId, sessionId, workerId),
    requestSnapshot: (workspaceId, sessionId, workerId) => {
      if (!gatewayRef.current) return Promise.reject(new Error("Worker gateway not ready"));
      return gatewayRef.current.requestSnapshot(workspaceId, sessionId, workerId);
    },
  });
  const studioPassword = randomBytes(24).toString("hex");
  await api.auth.provisionWorkspaceUser({
    workspaceId: FICTIONAL_WORKSPACE_ID, email: "studio-admin@example.test",
    password: studioPassword, displayName: "Studio Admin", role: "admin",
  });
  let expertUserId: string | undefined;
  let expertPassword: string | undefined;
  if (process.argv.includes("--expert-flow")) {
    expertPassword = randomBytes(24).toString("hex");
    expertUserId = await api.auth.provisionWorkspaceUser({
      workspaceId: FICTIONAL_WORKSPACE_ID, email: "ava.patel@example.test",
      password: expertPassword, displayName: "Ava Patel", role: "employee",
    });
    await database.db.update(employees).set({ userId: expertUserId })
      .where(eq(employees.id, FICTIONAL_EMPLOYEE_ID)).run();
    await api.experts.setPresence(FICTIONAL_WORKSPACE_ID, FICTIONAL_EMPLOYEE_ID, "available");
    await api.experts.setAvailability(FICTIONAL_WORKSPACE_ID, FICTIONAL_EMPLOYEE_ID, [{
      startUtc: new Date(Date.now() - 5 * 60_000).toISOString(),
      endUtc: new Date(Date.now() + 60 * 60_000).toISOString(),
    }]);
  }
  httpServer = createServer(api.app);
  gateway = new WorkerGateway(httpServer, api.workers, [webOrigin]);
  gatewayRef.current = gateway;
  await new Promise<void>((resolve) => { httpServer?.listen(apiPort, "127.0.0.1", resolve); });
  const address = httpServer.address();
  if (!address || typeof address === "string") throw new Error("API port unavailable");
  assert.equal(address.port, apiPort);
  if (process.argv.includes("--agent-join")) {
    agentProcess = spawn(process.execPath, [agentPath, "dev"], {
      cwd: fileURLToPath(new URL("../../agent/", import.meta.url)),
      env: { ...process.env, METAMATE_API_URL: apiUrl }, stdio: ["ignore", "pipe", "pipe"],
    });
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => { reject(new Error("Agent worker registration timed out")); }, 90_000);
      const onOutput = (chunk: Buffer) => {
        agentLog = (agentLog + chunk.toString()).slice(-60_000);
        agentFullLog += chunk.toString();
        if (chunk.toString().includes("registered worker")) {
          clearTimeout(timeout);
          resolve();
        }
      };
      agentProcess?.stdout?.on("data", onOutput);
      agentProcess?.stderr?.on("data", onOutput);
      agentProcess?.once("exit", () => {
        clearTimeout(timeout);
        reject(new Error("Agent worker exited before registration"));
      });
    });
  }
  const paired = await api.workers.pair(FICTIONAL_WORKSPACE_ID, {
    productId: product.id, authorizedOrigin: productOrigin,
  });
  workerBrowser = await chromium.launchPersistentContext(profile, {
    channel: "chromium", headless: process.argv.includes("--transport-only") && !humanVoice,
    args: [`--disable-extensions-except=${extensionPath}`, `--load-extension=${extensionPath}`],
  });
  const extensionWorker = workerBrowser.serviceWorkers()[0] ?? await workerBrowser.waitForEvent("serviceworker");
  const extensionOrigin = `chrome-extension://${new URL(extensionWorker.url()).host}`;
  const productPage = await workerBrowser.newPage();
  await productPage.setViewportSize({ width: 1280, height: 820 });
  await productPage.goto(`${productOrigin}/login`);
  await productPage.getByLabel("Email").fill(email);
  await productPage.getByLabel("Password").fill(password);
  await productPage.getByRole("button", { name: "Sign in" }).click();
  await productPage.waitForURL("**/shipments");
  const tabId = await extensionWorker.evaluate(async (url) => {
    const browserApi = (globalThis as unknown as { chrome: { tabs: {
      query: (filter: object) => Promise<{ url?: string; id?: number }[]>;
    } } }).chrome;
    return (await browserApi.tabs.query({})).find((tab) => tab.url === url)?.id;
  }, productPage.url());
  assert.ok(tabId);
  const setup = await workerBrowser.newPage();
  await setup.goto(`${extensionOrigin}/setup.html`);
  const response = await setup.evaluate((configuration) => {
    const browserApi = (globalThis as unknown as { chrome: { runtime: {
      sendMessage: (message: object) => Promise<unknown>;
    } } }).chrome;
    return browserApi.runtime.sendMessage({ type: "metamate:gateway-configure", configuration });
  }, { apiUrl, authorizedOrigin: productOrigin, tabId,
    workspaceId: paired.workspaceId, productId: paired.productId, workerId: paired.workerId,
    token: paired.token, livekitUrl: config.LIVEKIT_URL });
  assert.equal((response as { ok: boolean }).ok, true, "Extension refused worker configuration");
  await waitFor(async () => (await products.readiness(FICTIONAL_WORKSPACE_ID, product.id)).workerReady,
    "authenticated worker readiness");
  if (process.argv.includes("--guest-only")) {
    viewerBrowser = await chromium.launch({ channel: "chrome", headless: true });
    const studio = await viewerBrowser.newPage();
    await studio.goto(`${webOrigin}/studio`);
    await studio.getByLabel("Workspace ID").fill(FICTIONAL_WORKSPACE_ID);
    await studio.getByLabel("Email").fill("studio-admin@example.test");
    await studio.getByLabel("Password").fill(studioPassword);
    await studio.getByRole("button", { name: "Sign in" }).click();
    await studio.getByText("Administrator signed in.", { exact: false }).waitFor();
    await studio.getByLabel("Product name").fill("Studio-created LogiFlow");
    await studio.getByLabel("Approved sandbox origin").fill(productOrigin);
    const productResponse = studio.waitForResponse((item) => item.url().endsWith("/api/v1/products")
      && item.request().method() === "POST");
    await studio.getByRole("button", { name: "Register product" }).click();
    const productBody: unknown = await (await productResponse).json();
    const studioProduct = registeredProductSchema.parse((productBody as { data?: unknown }).data);
    await studio.getByText("Studio-created LogiFlow", { exact: true }).waitFor();
    const pairResponse = studio.waitForResponse((item) => item.url().endsWith("/api/v1/workers/pair")
      && item.request().method() === "POST");
    await studio.getByRole("button", { name: "Issue worker pairing" }).click();
    const pairBody: unknown = await (await pairResponse).json();
    const studioWorker = workerPairingResponseSchema.parse((pairBody as { data?: unknown }).data);
    await studio.getByLabel("One-hour pairing token").waitFor();
    const stopped = await setup.evaluate(() => {
      const browserApi = (globalThis as unknown as { chrome: { runtime: {
        sendMessage: (message: object) => Promise<{ ok: boolean }>;
      } } }).chrome;
      return browserApi.runtime.sendMessage({ type: "metamate:gateway-stop" });
    });
    assert.equal(stopped.ok, true);
    const switched = await setup.evaluate((configuration) => {
      const browserApi = (globalThis as unknown as { chrome: { runtime: {
        sendMessage: (message: object) => Promise<{ ok: boolean }>;
      } } }).chrome;
      return browserApi.runtime.sendMessage({ type: "metamate:gateway-configure", configuration });
    }, { apiUrl, authorizedOrigin: productOrigin, tabId,
      workspaceId: studioWorker.workspaceId, productId: studioProduct.id, workerId: studioWorker.workerId,
      token: studioWorker.token, livekitUrl: config.LIVEKIT_URL });
    assert.equal(switched.ok, true);
    await waitFor(async () => (await products.readiness(FICTIONAL_WORKSPACE_ID, studioProduct.id)).workerReady,
      "Studio-paired worker readiness");
    await studio.getByRole("button", { name: "Refresh" }).click();
    await studio.getByText("ready for allocation", { exact: false }).waitFor();
    await studio.getByRole("button", { name: "Issue demo link" }).click();
    const studioLink = await studio.locator("a.guest-link").getAttribute("href");
    if (!studioLink?.startsWith("/demo/")) throw new Error("Studio did not issue a scoped guest link");
    const studioGrant = await products.resolveLink(studioLink.slice("/demo/".length));
    assert.equal(studioGrant.productName, "Studio-created LogiFlow");
    await studio.context().grantPermissions(["clipboard-read", "clipboard-write"], { origin: webOrigin });
    await studio.getByRole("button", { name: "Copy guest link" }).click();
    await studio.getByText("Copied.", { exact: true }).waitFor();
    assert.equal(await studio.evaluate(() => navigator.clipboard.readText()), `${webOrigin}${studioLink}`);
    await mkdir(new URL("../../web/test-results/", import.meta.url), { recursive: true });
    await studio.screenshot({ path: fileURLToPath(new URL("../../web/test-results/studio-c07.png", import.meta.url)), fullPage: true });
    const guest = await viewerBrowser.newPage();
    const studioSlug = studioLink.slice("/demo/".length);
    await guest.goto(`${webOrigin}${studioLink}`);
    await guest.getByRole("heading", { name: "Meet Studio-created LogiFlow live." }).waitFor();
    await guest.screenshot({ path: fileURLToPath(new URL("../../web/test-results/guest-c07.png", import.meta.url)), fullPage: true });
    await guest.getByRole("checkbox").check();
    await guest.getByRole("button", { name: "Start live demo" }).click();
    await guest.waitForURL("**/meeting");
    await guest.waitForFunction(() => document.querySelector(".meeting-status")?.textContent === "Connected", undefined,
      { timeout: 20_000 });
    const guestSessionId = await guest.evaluate(() => {
      const state: unknown = history.state;
      return state && typeof state === "object" && "usr" in state && state.usr &&
        typeof state.usr === "object" && "sessionId" in state.usr ? String(state.usr.sessionId) : "";
    });
    assert.ok(guestSessionId);
    const guestSession = await sessions.guestStatus(guestSessionId, studioSlug);
    assert.equal(guestSession.state, "preparing");
    roomName = guestSession.roomName;
    const participants = await livekit.room.listParticipants(roomName);
    assert.ok(participants.some((participant) => participant.identity.startsWith("prospect:")),
      "LiveKit did not report the extensionless guest participant");
    if (process.argv.includes("--expert-flow")) {
      assert.ok(expertUserId && expertPassword);
      await guest.getByLabel("Expertise").selectOption("product");
      await guest.getByLabel("Your question").fill("How does the shipment status report help operations?");
      await guest.getByLabel("I consent to share this question", { exact: false }).check();
      await guest.getByRole("button", { name: "Invite expert" }).click();
      await guest.getByText("Ava Patel", { exact: false }).waitFor();
      expertBrowser = await chromium.launch({ channel: "chrome", headless: true });
      const expert = await expertBrowser.newPage();
      await expert.goto(`${webOrigin}/expert`);
      await expert.getByLabel("Workspace ID").fill(FICTIONAL_WORKSPACE_ID);
      await expert.getByLabel("Email").fill("ava.patel@example.test");
      await expert.getByLabel("Password").fill(expertPassword);
      await expert.getByRole("button", { name: "Sign in" }).click();
      await expert.getByText("How does the shipment status report help operations?").waitFor();
      await expert.screenshot({ path: fileURLToPath(new URL("../../web/test-results/expert-inbox.png", import.meta.url)), fullPage: true });
      const assigned = await invitations.listForEmployee(FICTIONAL_WORKSPACE_ID, expertUserId);
      const invitation = assigned.find((item) => item.sessionId === guestSessionId);
      assert.ok(invitation, "Invitation was not assigned to the authenticated employee");
      await expert.getByRole("button", { name: "Accept and join" }).click();
      await expert.locator(".meeting-status").filter({ hasText: "Connected" }).waitFor();
      await expert.getByText("Your presence is verified in the original room.").waitFor();
      assert.ok((await livekit.room.listParticipants(roomName)).some((item) =>
        item.identity === `expert:${invitation.id}`), "Expert identity missing from original provider room");
      await guest.getByText("Joined this call", { exact: false }).waitFor();
      await expert.screenshot({ path: fileURLToPath(new URL("../../web/test-results/expert-meeting.png", import.meta.url)), fullPage: true });
      await guest.screenshot({ path: fileURLToPath(new URL("../../web/test-results/guest-handover.png", import.meta.url)), fullPage: true });
      console.log("H02/H04 code subset passed: authenticated employee accepted an assigned guest invitation in a separate Chrome process, joined the original LiveKit room, and guest status reflected server-confirmed expert presence. This was automated, not a human handover.");
    } else {
      console.log("C07 live guest passed: Product Studio signed in, registered, paired and published real API resources; an extensionless browser opened a scoped link, consented, started an API session and joined the real LiveKit room in preparing state.");
    }
  } else {
  const started = await sessions.start(link.slug, randomUUID());
  roomName = started.roomName;
  if (process.argv.includes("--agent-join")) {
    viewerBrowser = await chromium.launch({ channel: "chromium", headless: !humanVoice,
      ...(humanVoice ? { args: ["--use-fake-ui-for-media-stream", "--autoplay-policy=no-user-gesture-required"] } : {}),
      ...(spokenSmoke ? { args: ["--autoplay-policy=no-user-gesture-required", "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream",
        `--use-file-for-fake-audio-capture=${spokenAudioFile}%noloop`] } : {}),
    });
    const agentViewer = await viewerBrowser.newPage();
    await agentViewer.addInitScript(({ url, token, id }) => {
      history.replaceState({ usr: { url, token, sessionId: id }, key: "c05-voice", idx: 0 }, "", "/meeting");
    }, { url: config.LIVEKIT_URL, token: started.token, id: started.sessionId });
    await agentViewer.goto(`${webOrigin}/meeting`);
    await agentViewer.waitForFunction(() =>
      document.querySelector(".meeting-status")?.textContent === "Connected", undefined, { timeout: 60_000 });
    if (spokenSmoke) {
      await agentViewer.evaluate(() => {
        const probe = { lastSoundAt: 0, peak: 0 };
        Object.assign(window, { metamateAudioProbe: probe });
        const context = new AudioContext();
        const connected = new Set<HTMLAudioElement>();
        const analysers: AnalyserNode[] = [];
        setInterval(() => {
          for (const audio of document.querySelectorAll<HTMLAudioElement>(".meeting-audio audio")) {
            if (connected.has(audio) || !(audio.srcObject instanceof MediaStream)) continue;
            const analyser = context.createAnalyser();
            context.createMediaStreamSource(audio.srcObject).connect(analyser);
            analysers.push(analyser); connected.add(audio);
          }
          for (const analyser of analysers) {
            const samples = new Float32Array(analyser.fftSize);
            analyser.getFloatTimeDomainData(samples);
            const peak = samples.reduce((max, value) => Math.max(max, Math.abs(value)), 0);
            probe.peak = Math.max(probe.peak, peak);
            if (peak > 0.001) probe.lastSoundAt = Date.now();
          }
        }, 50);
        void context.resume();
      });
    }
    try {
      await waitFor(async () => (await livekit.room.listParticipants(started.roomName))
        .some((item) => item.tracks.some((track) => track.source === TrackSource.MICROPHONE)),
      "real agent microphone publication", 180_000);
    } catch (error) {
      const participants = await livekit.room.listParticipants(started.roomName);
      const redacted = agentLog.replaceAll(agentToken ?? "not-a-token", "[agent credential redacted]")
        .replace(/[A-Za-z0-9_-]{40,}/g, "[long value redacted]");
      const tracks = participants.map((item) => ({ identity: item.identity,
        sources: item.tracks.map((track) => track.source) }));
      console.error(`Agent join diagnostics: ${JSON.stringify(tracks)}; worker exit ${String(agentProcess?.exitCode)}; recent worker output:\n${redacted.slice(-5_000)}`);
      throw error;
    }
    console.log(spokenSmoke
      ? "C05 voice startup subset passed: Gemini joined the real room and published a microphone track before the synthetic spoken request."
      : "C05 voice startup subset passed: the explicitly dispatched LiveKit agent joined the real room and published a microphone track. No spoken user request was tested.");
    const evidenceLines = () => agentLog.split(/\r?\n/).filter((line) => line.includes("metamate:evidence"));
    const awaitVerifiedReply = async (label: string, timeoutMs: number) => {
      try {
        await waitFor(() => Promise.resolve(evidenceLines().some((line, index, lines) =>
          line.includes('"verified":true') && lines.slice(0, index).some((earlier) => earlier.includes('"user_transcript"')) &&
          lines.slice(index + 1).some((later) => later.includes('"role":"assistant"')))), label, timeoutMs);
      } finally {
        console.log(`Agent evidence:\n${evidenceLines().map((line) => line.replace(/^.*metamate:evidence /, "")).join("\n")}`);
      }
    };
    if (humanVoice) {
      await agentViewer.waitForTimeout(4_000);
      await agentViewer.getByRole("button", { name: "Turn on mic" }).click();
      await waitFor(async () => (await livekit.room.listParticipants(started.roomName))
        .some((item) => item.identity.startsWith("prospect:") &&
          item.tracks.some((track) => track.source === TrackSource.MICROPHONE)),
      "operator prospect microphone publication", 30_000);
      console.log("SPEAK_NOW: in the visible meeting window, ask MetaMate in your own words to show something in LogiFlow (for example reports or delayed shipments). Waiting up to 4 minutes.");
      await awaitVerifiedReply("human spoken request, verified action and agent reply", 240_000);
      await agentViewer.waitForTimeout(15_000);
      console.log(`C05 human voice run: product URL ${new URL(productPage.url()).pathname}. Confirm aloud/afterwards whether the spoken answer was heard and correct.`);
    }
    if (spokenSmoke) {
      await agentViewer.waitForTimeout(4_000);
      await agentViewer.getByRole("button", { name: "Turn on mic" }).click();
      await waitFor(async () => (await livekit.room.listParticipants(started.roomName))
        .some((item) => item.identity.startsWith("prospect:") &&
          item.tracks.some((track) => track.source === TrackSource.MICROPHONE)),
      "synthetic prospect microphone publication", 20_000);
      try { await productPage.waitForURL("**/reports", { timeout: 90_000 }); }
      catch (error) {
        const participants = await livekit.room.listParticipants(started.roomName);
        const tracks = participants.map((item) => ({ identity: item.identity,
          sources: item.tracks.map((track) => track.source) }));
        const redacted = agentLog.replaceAll(agentToken ?? "not-a-token", "[agent credential redacted]")
          .replace(/[A-Za-z0-9_-]{40,}/g, "[long value redacted]");
        console.error(`Synthetic speech diagnostics: ${JSON.stringify(tracks)}; product URL ${productPage.url()}; recent worker output:\n${redacted.slice(-5_000)}`);
        throw error;
      }
      const actionCompletedAt = Date.now();
      await awaitVerifiedReply("agent reply after verified action", 90_000);
      await agentViewer.waitForFunction((completedAt) => {
        const probe = (window as unknown as { metamateAudioProbe?: { lastSoundAt: number } }).metamateAudioProbe;
        return !!probe && probe.lastSoundAt > completedAt;
      }, actionCompletedAt, { timeout: 45_000 });
      console.log("Guest received non-silent reply audio after the Reports navigation (Web Audio measurement).");
    }
  }
  await waitFor(async () => extensionWorker.evaluate(async () => {
    const browserApi = (globalThis as unknown as { chrome: { storage: { session: {
      get: (key: string) => Promise<{ captureState?: { state?: string } }>;
    } } } }).chrome;
    return (await browserApi.storage.session.get("captureState")).captureState?.state === "armed";
  }), "assigned session capture arming");
  const observeSnapshot = async () => extensionWorker.evaluate(async (selectedTabId) => {
    const browserApi = (globalThis as unknown as { chrome: { tabs: {
      sendMessage: (id: number, message: object) => Promise<{ snapshot?: unknown }>;
    } } }).chrome;
    return (await browserApi.tabs.sendMessage(selectedTabId, { type: "metamate:observe" })).snapshot;
  }, tabId) as Promise<{ snapshotId: string; discoveredElements: { id: string; label: string }[] }>;
  const transportSnapshot = await observeSnapshot();
  const observed = await gateway.execute(paired.workspaceId, {
    action: "observe", sessionId: started.sessionId, workerId: paired.workerId,
    commandId: randomUUID(), snapshotId: transportSnapshot.snapshotId,
    ...(humanVoice ? {} : { expectedOutcome: spokenSmoke ? "Shipment status" : "Shipments" }), timeoutMs: 15_000,
  });
  assert.equal(observed.success, true);
  assert.equal(observed.verified, true);
  assert.ok(observed.newSnapshotId && observed.newSnapshotId !== transportSnapshot.snapshotId);
  if (spokenSmoke) {
    assert.ok(observed.evidence.visibleText.includes("Shipment status"),
      "Synthetic spoken request did not produce verified Reports evidence");
    console.log("C05 synthetic spoken subset passed: a generated speech request caused Gemini to invoke a safe observed browser action and reach the real LogiFlow Reports page. Human unscripted speech and the correct spoken explanation remain unverified.");
  } else if (process.argv.includes("--agent-browser")) {
    assert.ok(agentToken, "Session did not issue an agent-only credential");
    const browserPath = `${apiUrl}/api/v1/agent/sessions/${started.sessionId}`;
    const unauthorized = await fetch(`${browserPath}/snapshot`, {
      headers: { authorization: `Bearer ${paired.token}` },
    });
    assert.equal(unauthorized.status, 403, "Worker token reached agent-only browser route");
    const snapshotResponse = await fetch(`${browserPath}/snapshot`, {
      headers: { authorization: `Bearer ${agentToken}` },
    });
    assert.equal(snapshotResponse.status, 200);
    const body: unknown = await snapshotResponse.json();
    const latest = pageSnapshotSchema.parse((body as { data?: unknown }).data);
    assert.equal(latest.sessionId, started.sessionId);
    const reports = latest.discoveredElements.find((item) => item.label === "Reports");
    assert.ok(reports);
    assert.ok(reports.allowedActions.includes("click"));
    const stale = await fetch(`${browserPath}/commands`, {
      method: "POST", headers: { authorization: `Bearer ${agentToken}`, "content-type": "application/json" },
      body: JSON.stringify({ action: "click", snapshotId: randomUUID(), elementId: reports.id }),
    });
    assert.equal(stale.status, 409, "Stale agent snapshot was accepted");
    const actionResponse = await fetch(`${browserPath}/commands`, {
      method: "POST", headers: { authorization: `Bearer ${agentToken}`, "content-type": "application/json" },
      body: JSON.stringify({ action: "click", snapshotId: latest.snapshotId,
        elementId: reports.id, expectedOutcome: "Shipment status" }),
    });
    assert.equal(actionResponse.status, 200);
    const actionBody: unknown = await actionResponse.json();
    const actionData = (actionBody as { data?: { result?: { success?: boolean; verified?: boolean;
      currentUrl?: string }; snapshot?: { snapshotId?: string } } }).data;
    assert.equal(actionData?.result?.success, true);
    assert.equal(actionData.result.verified, true);
    assert.ok(actionData.snapshot?.snapshotId && actionData.snapshot.snapshotId !== latest.snapshotId);
    await productPage.waitForURL("**/reports");
    console.log("C05 browser gateway subset passed: scoped agent credential read fresh LogiFlow snapshot and requested a verified Reports action through API and paired MV3 worker. No AI speech was tested.");
  } else if (process.argv.includes("--transport-only")) {
    console.log("G1 transport subset passed: authenticated API-to-extension observe command returned fresh verified LogiFlow evidence. Live media remains unverified in this run.");
  } else {
  await productPage.bringToFront();
  viewerBrowser = await chromium.launch({ channel: "chrome", headless: true });
  const viewer = await viewerBrowser.newPage();
  await viewer.addInitScript(({ url, token, id }) => {
    history.replaceState({ usr: { url, token, sessionId: id }, key: "g1-live", idx: 0 }, "", "/meeting");
  }, { url: config.LIVEKIT_URL, token: started.token, id: started.sessionId });
  await viewer.goto(`${webOrigin}/meeting`);
  await viewer.waitForFunction(() => document.querySelector(".meeting-status")?.textContent === "Connected", undefined,
    { timeout: 20_000 });
  console.log("READY_FOR_OPERATOR_CLICK: In visible Chrome, select LogiFlow Shipments and click MetaMate Worker once. G1 will then send an authenticated browser command while the viewer watches the tab.");
  await waitFor(async () => extensionWorker.evaluate(async () => {
    const browserApi = (globalThis as unknown as { chrome: { storage: { session: {
      get: (key: string) => Promise<{ captureState?: { state?: string } }>;
    } } } }).chrome;
    return (await browserApi.storage.session.get("captureState")).captureState?.state === "published";
  }), "operator-activated screen publication", 300_000);
  await viewer.waitForFunction(() => {
    const video = document.querySelector<HTMLVideoElement>('video[aria-label="Live product screen"]');
    return !!video && video.videoWidth > 0 && video.readyState >= 2;
  }, undefined, { timeout: 20_000 });
  const worker = (await livekit.room.listParticipants(roomName)).find((item) => item.identity === `worker:${paired.workerId}`);
  assert.ok(worker?.tracks.some((track) => track.source === TrackSource.SCREEN_SHARE));
  await mkdir(new URL("../../web/test-results/", import.meta.url), { recursive: true });
  const first = await viewer.locator('video[aria-label="Live product screen"]').screenshot({
    path: fileURLToPath(new URL("../../web/test-results/g1-shipments.png", import.meta.url)),
  });
  const snapshot = await observeSnapshot();
  const reports = snapshot.discoveredElements.find((element) => element.label === "Reports");
  assert.ok(reports, "Actual Reports element missing from page snapshot");
  const result = await gateway.execute(paired.workspaceId, {
    action: "click", sessionId: started.sessionId, workerId: paired.workerId,
    commandId: randomUUID(), snapshotId: snapshot.snapshotId, elementId: reports.id,
    expectedOutcome: "Shipment status", timeoutMs: 15_000,
  });
  assert.equal(result.success, true, "Authenticated command did not succeed");
  assert.equal(result.verified, true, "Command result lacked fresh outcome verification");
  assert.ok(result.newSnapshotId && result.newSnapshotId !== snapshot.snapshotId);
  await productPage.waitForURL("**/reports");
  await viewer.waitForTimeout(2_000);
  const second = await viewer.locator('video[aria-label="Live product screen"]').screenshot({
    path: fileURLToPath(new URL("../../web/test-results/g1-reports.png", import.meta.url)),
  });
  assert.notEqual(createHash("sha256").update(first).digest("hex"), createHash("sha256").update(second).digest("hex"));
  console.log("G1 live passed: authenticated API-to-extension click returned fresh verified Reports evidence while the real designated tab was visible in the same LiveKit room.");
  }
  }
} finally {
  agentProcess?.kill();
  const agentLogFile = process.env.METAMATE_AGENT_LOG_FILE;
  if (agentLogFile && agentFullLog) {
    // Ignored local diagnostics only; strip ESC bytes, the session agent credential and long opaque values.
    await writeFile(agentLogFile, agentFullLog.replaceAll(String.fromCharCode(27), "")
      .replaceAll(agentToken ?? "not-a-token", "[agent credential redacted]")
      .replace(/[A-Za-z0-9_-]{40,}/g, "[long value redacted]")).catch(() => undefined);
  }
  await viewerBrowser?.close();
  await expertBrowser?.close();
  await workerBrowser?.close();
  await gateway?.close();
  if (httpServer) await new Promise<void>((resolve) => { httpServer?.close(() => { resolve(); }); });
  database.close();
  productProcess.kill();
  preview.kill();
  if (roomName) await rooms.deleteRoom(roomName).catch(() => undefined);
  await rm(profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 500 });
}
