import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { TrackSource } from "@livekit/protocol";
import { LiveKitAPI } from "livekit-server-sdk";
import { chromium } from "playwright-core";

import { LiveKitRoomService, loadLiveKitConfig } from "../src/modules/livekit/room-service.js";

async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => { server.listen(0, "127.0.0.1", resolve); });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("No local port available");
  await new Promise<void>((resolve) => { server.close(() => { resolve(); }); });
  return address.port;
}

async function waitForHttp(url: string): Promise<void> {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try { if ((await fetch(url, { signal: AbortSignal.timeout(500) })).ok) return; }
    catch { /* local service is starting */ }
    await new Promise<void>((resolve) => { setTimeout(resolve, 200); });
  }
  throw new Error(`Local service did not start: ${url}`);
}

const config = loadLiveKitConfig(process.env);
const service = new LiveKitRoomService(config);
const api = new LiveKitAPI({ host: config.LIVEKIT_URL, apiKey: config.LIVEKIT_API_KEY,
  secret: config.LIVEKIT_API_SECRET, requestTimeout: 10 });
const sessionId = randomUUID();
const productId = randomUUID();
const workerId = randomUUID();
const roomName = await service.createRoom(sessionId);
const workerToken = await service.participantToken(roomName, "worker", workerId);
const prospectToken = await service.participantToken(roomName, "prospect", randomUUID());
const productPort = await freePort();
const webPort = await freePort();
const productOrigin = `http://127.0.0.1:${String(productPort)}`;
const webOrigin = `http://127.0.0.1:${String(webPort)}`;
const profile = await mkdtemp(join(tmpdir(), "metamate-capture-live-"));
const extensionPath = fileURLToPath(new URL("../../extension/dist/", import.meta.url));
const productPath = fileURLToPath(new URL("../../demo-product/dist/server.js", import.meta.url));
const vitePath = fileURLToPath(new URL("../../web/node_modules/vite/bin/vite.js", import.meta.url));
const email = "capture-operator@example.test";
const password = randomBytes(24).toString("hex");
const product = spawn(process.execPath, [productPath], {
  env: { ...process.env, NODE_ENV: "test", LOGIFLOW_PORT: String(productPort),
    LOGIFLOW_DATABASE_URL: "file::memory:", LOGIFLOW_DEMO_EMAIL: email, LOGIFLOW_DEMO_PASSWORD: password },
  stdio: "ignore",
});
const preview = spawn(process.execPath, [vitePath, "preview", "--host", "127.0.0.1", "--port", String(webPort), "--strictPort"], {
  cwd: fileURLToPath(new URL("../../web/", import.meta.url)), stdio: "ignore",
});
let workerBrowser: Awaited<ReturnType<typeof chromium.launchPersistentContext>> | undefined;
let viewerBrowser: Awaited<ReturnType<typeof chromium.launch>> | undefined;

try {
  await Promise.all([waitForHttp(`${productOrigin}/health`), waitForHttp(webOrigin)]);
  workerBrowser = await chromium.launchPersistentContext(profile, {
    channel: "chrome", headless: false,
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
    const browserApi = (globalThis as unknown as { chrome: { tabs: { query: (filter: object) => Promise<{ url?: string; id?: number }[]> } } }).chrome;
    const tabs = await browserApi.tabs.query({});
    return tabs.find((tab) => tab.url === url)?.id;
  }, productPage.url());
  assert.ok(tabId, "Product tab was not available to extension");
  const setup = await workerBrowser.newPage();
  await setup.goto(`${extensionOrigin}/setup.html`);
  await setup.getByLabel("Product tab").selectOption(String(tabId));
  await setup.getByLabel("Session ID").fill(sessionId);
  await setup.getByLabel("Product ID").fill(productId);
  await setup.getByLabel("Worker ID").fill(workerId);
  await setup.getByLabel("LiveKit URL").fill(config.LIVEKIT_URL);
  await setup.getByLabel("Scoped worker meeting token").fill(workerToken);
  await setup.getByRole("button", { name: "Arm selected tab" }).click();
  await setup.locator("#status").filter({ hasText: "Armed" }).waitFor();
  await productPage.bringToFront();
  viewerBrowser = await chromium.launch({ channel: "chrome", headless: true });
  const viewer = await viewerBrowser.newPage();
  await viewer.addInitScript(({ url, token, id }) => {
    history.replaceState({ usr: { url, token, sessionId: id }, key: "capture-operator", idx: 0 }, "", "/meeting");
  }, { url: config.LIVEKIT_URL, token: prospectToken, id: sessionId });
  await viewer.goto(`${webOrigin}/meeting`);
  await viewer.waitForFunction(() => document.querySelector(".meeting-status")?.textContent === "Connected", undefined, { timeout: 20_000 });
  console.log("READY_FOR_OPERATOR_CLICK: In the visible Chrome window, open the LogiFlow Shipments tab and click the MetaMate Worker toolbar icon once. The extension may be inside Chrome's Extensions menu. No token or password is needed.");
  let published = false;
  for (let attempt = 0; attempt < 300; attempt += 1) {
    const state = await extensionWorker.evaluate(async () => {
      const browserApi = (globalThis as unknown as { chrome: { storage: { session: { get: (key: string) => Promise<{ captureState?: { state?: string; reason?: string } }> } } } }).chrome;
      return (await browserApi.storage.session.get("captureState")).captureState;
    });
    if (state?.state === "published") { published = true; break; }
    if (state?.state === "disconnected") throw new Error(`Capture stopped: ${state.reason ?? "unknown reason"}`);
    await new Promise<void>((resolve) => { setTimeout(resolve, 1_000); });
  }
  assert.ok(published, "Operator did not activate capture within five minutes");
  await viewer.waitForFunction(() => {
    const video = document.querySelector<HTMLVideoElement>('video[aria-label="Live product screen"]');
    return !!video && video.videoWidth > 0 && video.readyState >= 2;
  }, undefined, { timeout: 20_000 });
  const worker = (await api.room.listParticipants(roomName)).find((item) => item.identity === `worker:${workerId}`);
  assert.ok(worker?.tracks.some((track) => track.source === TrackSource.SCREEN_SHARE), "LiveKit did not report the worker screen track");
  const outputDir = new URL("../../web/test-results/", import.meta.url);
  await mkdir(outputDir, { recursive: true });
  const first = await viewer.locator('video[aria-label="Live product screen"]').screenshot({
    path: fileURLToPath(new URL("../../web/test-results/capture-shipments.png", import.meta.url)),
  });
  await productPage.goto(`${productOrigin}/reports`);
  await productPage.getByRole("heading", { name: "Shipment status" }).waitFor();
  await viewer.waitForTimeout(2_000);
  const second = await viewer.locator('video[aria-label="Live product screen"]').screenshot({
    path: fileURLToPath(new URL("../../web/test-results/capture-reports.png", import.meta.url)),
  });
  assert.notEqual(createHash("sha256").update(first).digest("hex"), createHash("sha256").update(second).digest("hex"),
    "Remote product screen did not change after navigation");
  console.log("T06 live capture passed: operator-activated designated tab published to LiveKit; remote viewer decoded video before and after same-origin navigation.");
} finally {
  await viewerBrowser?.close();
  await workerBrowser?.close();
  product.kill();
  preview.kill();
  await api.room.deleteRoom(roomName);
  await rm(profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 500 });
}
