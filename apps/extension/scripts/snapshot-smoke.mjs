import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { pageSnapshotSchema } from "@metamate/shared";
import { chromium } from "playwright-core";

async function freePort() {
  const server = createServer();
  await new Promise((resolve) => { server.listen(0, "127.0.0.1", resolve); });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Unable to allocate local port");
  await new Promise((resolve) => { server.close(resolve); });
  return address.port;
}

const port = await freePort();
const baseUrl = `http://127.0.0.1:${port}`;
const email = "snapshot-operator@example.test";
const password = randomBytes(24).toString("hex");
const secret = randomBytes(20).toString("hex");
const profilePath = await mkdtemp(join(tmpdir(), "metamate-snapshot-"));
const extensionPath = fileURLToPath(new URL("../dist/", import.meta.url));
const harnessPath = join(extensionPath, "test-harness.html");
await writeFile(harnessPath, "<!doctype html><title>MetaMate smoke harness</title>");
const productPath = fileURLToPath(new URL("../../demo-product/dist/server.js", import.meta.url));
const product = spawn(process.execPath, [productPath], {
  env: {
    ...process.env,
    NODE_ENV: "test",
    LOGIFLOW_PORT: String(port),
    LOGIFLOW_DATABASE_URL: "file::memory:",
    LOGIFLOW_DEMO_EMAIL: email,
    LOGIFLOW_DEMO_PASSWORD: password,
  },
  stdio: "ignore",
});
let context;
try {
  let ready = false;
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try {
      ready = (await fetch(`${baseUrl}/health`, { signal: AbortSignal.timeout(500) })).ok;
      if (ready) break;
    } catch { /* wait for local sandbox startup */ }
    await new Promise((resolve) => { setTimeout(resolve, 200); });
  }
  assert.ok(ready, "LogiFlow sandbox did not start");
  context = await chromium.launchPersistentContext(profilePath, {
    channel: "chrome", headless: true,
    args: [`--disable-extensions-except=${extensionPath}`, `--load-extension=${extensionPath}`],
  });
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
  const controlPage = await context.newPage();
  await controlPage.goto(`chrome-extension://${new URL(worker.url()).host}/test-harness.html`);
  const scope = {
    authorizedOrigin: baseUrl,
    sessionId: randomUUID(),
    productId: randomUUID(),
    workerId: randomUUID(),
  };
  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 450 });
  await page.goto(`${baseUrl}/login?token=${secret}`);
  const tabId = await worker.evaluate(async (origin) => {
    const tabs = await chrome.tabs.query({});
    return tabs.find((tab) => tab.url?.startsWith(origin))?.id;
  }, baseUrl);
  assert.ok(tabId);
  await worker.evaluate((value) => chrome.storage.local.set({ observationScope: value }), { ...scope, tabId });
  const verifyLogin = async () => worker.evaluate(async (selectedTabId) => {
    return chrome.tabs.sendMessage(selectedTabId, { type: "metamate:verify-login" });
  }, tabId);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  assert.equal((await verifyLogin()).authenticated, false);
  const observe = async () => worker.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) throw new Error("Active sandbox tab not found");
    return chrome.tabs.sendMessage(tab.id, { type: "metamate:observe" });
  });
  const loginResult = await observe();
  assert.equal(loginResult.ok, true);
  const loginSnapshot = pageSnapshotSchema.parse(loginResult.snapshot);
  assert.equal(loginSnapshot.pageUrl, `${baseUrl}/login`);
  assert.ok(!JSON.stringify(loginSnapshot).includes(password));
  assert.ok(!JSON.stringify(loginSnapshot).includes(secret));
  assert.ok(!loginSnapshot.discoveredElements.some((element) => element.type === "password"));
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL("**/shipments");
  assert.equal((await verifyLogin()).authenticated, true);
  const first = pageSnapshotSchema.parse((await observe()).snapshot);
  const second = pageSnapshotSchema.parse((await observe()).snapshot);
  assert.ok(first.discoveredElements.some((element) => element.label === "Reports"));
  assert.ok(first.discoveredElements.some((element) => element.label === "Status filter"));
  assert.notEqual(first.snapshotId, second.snapshotId);
  assert.deepEqual(first.discoveredElements.map((element) => element.id), second.discoveredElements.map((element) => element.id));
  const execute = async (command) => controlPage.evaluate(
    (input) => chrome.runtime.sendMessage({ type: "metamate:execute", command: input }), command,
  );
  await page.bringToFront();
  const command = (snapshot, action) => ({
    sessionId: scope.sessionId, workerId: scope.workerId, commandId: randomUUID(),
    snapshotId: snapshot.snapshotId, timeoutMs: 5_000, ...action,
  });
  const scrolled = await execute(command(second, { action: "scroll", direction: "down", distancePx: 200 }));
  assert.equal(scrolled.result.verified, true);
  assert.ok(await page.evaluate(() => window.scrollY > 0));
  const afterScroll = pageSnapshotSchema.parse((await observe()).snapshot);
  const filterId = afterScroll.discoveredElements.find((element) => element.label === "Status filter")?.id;
  assert.ok(filterId);
  const selected = await execute(command(afterScroll, { action: "select", elementId: filterId, value: "delayed" }));
  assert.equal(selected.result.verified, true);
  assert.equal(await page.getByLabel("Status filter").inputValue(), "delayed");
  const stale = await execute(command(afterScroll, { action: "scroll", direction: "up", distancePx: 100 }));
  assert.equal(stale.result.errorCode, "STALE_SNAPSHOT");
  const afterSelect = pageSnapshotSchema.parse((await observe()).snapshot);
  const applyId = afterSelect.discoveredElements.find((element) => element.label === "Apply filter")?.id;
  assert.ok(applyId);
  const applied = await execute(command(afterSelect, { action: "click", elementId: applyId }));
  assert.equal(applied.result.verified, true);
  await page.waitForURL("**/shipments?status=delayed");
  assert.equal(await page.locator("tbody tr").count(), 2);
  const afterFilter = pageSnapshotSchema.parse((await observe()).snapshot);
  const navigated = await execute(command(afterFilter, { action: "navigate", url: `${baseUrl}/reports`, expectedOutcome: "Shipment status" }));
  assert.equal(navigated.result.verified, true);
  await page.getByRole("heading", { name: "Shipment status" }).waitFor();
  const reportSnapshot = pageSnapshotSchema.parse((await observe()).snapshot);
  const signOutId = reportSnapshot.discoveredElements.find((element) => element.label === "Sign out")?.id;
  assert.ok(signOutId);
  const unsafe = await execute(command(reportSnapshot, { action: "click", elementId: signOutId }));
  assert.equal(unsafe.result.errorCode, "FORBIDDEN_ACTION");
  const outside = await execute(command(reportSnapshot, { action: "navigate", url: "https://example.com/" }));
  assert.equal(outside.result.errorCode, "NAVIGATION_BLOCKED");
  assert.equal(new URL(page.url()).pathname, "/reports");
  const invalidCapture = await controlPage.evaluate(() => chrome.runtime.sendMessage({
    type: "metamate:capture-configure", configuration: { tabId: -1 },
  }));
  assert.equal(invalidCapture.code, "INVALID_CONFIGURATION");
  const setupPage = await context.newPage();
  await setupPage.goto(`chrome-extension://${new URL(worker.url()).host}/setup.html`);
  await setupPage.getByLabel("Product tab").selectOption(String(tabId));
  await setupPage.getByLabel("Session ID").fill(scope.sessionId);
  await setupPage.getByLabel("Product ID").fill(scope.productId);
  await setupPage.getByLabel("Worker ID").fill(scope.workerId);
  await setupPage.getByLabel("LiveKit URL").fill("wss://capture-smoke.invalid");
  await setupPage.getByLabel("Scoped worker meeting token").fill("capture-smoke-token-placeholder");
  await setupPage.getByRole("button", { name: "Verify signed-in tab" }).click();
  await setupPage.locator("#login-status").filter({ hasText: "verified" }).waitFor();
  await setupPage.getByRole("button", { name: "Arm selected tab" }).click();
  await setupPage.locator("#status").filter({ hasText: "Armed" }).waitFor();
  assert.equal((await worker.evaluate(() => chrome.storage.session.get("captureState"))).captureState.state, "armed");
  assert.equal(await setupPage.getByLabel("Scoped worker meeting token").inputValue(), "");
  await context.clearCookies();
  await page.goto(`${baseUrl}/login`);
  await page.waitForTimeout(250);
  assert.equal(new URL(page.url()).pathname, "/login");
  assert.equal((await verifyLogin()).authenticated, false);
  assert.equal((await worker.evaluate(() => chrome.storage.session.get("captureState"))).captureState.state, "disconnected");
  assert.equal((await worker.evaluate(() => chrome.storage.session.get("captureConfiguration"))).captureConfiguration, undefined);
  await page.goto(`http://localhost:${port}/login`);
  await page.waitForTimeout(250);
  assert.equal(new URL(page.url()).pathname, "/login");
  assert.equal((await worker.evaluate(() => chrome.storage.session.get("captureState"))).captureState.state, "disconnected");
  assert.equal((await worker.evaluate(() => chrome.storage.session.get("captureConfiguration"))).captureConfiguration, undefined);
  await worker.evaluate((value) => chrome.storage.local.set({ observationScope: value }), {
    ...scope, tabId, authorizedOrigin: baseUrl,
  });
  await page.bringToFront();
  assert.equal((await observe()).code, "UNAUTHORIZED_ORIGIN");
  console.log("T03/T04/T06/C03 safety Chrome smoke passed: LogiFlow actions, login verification, secret exclusion and capture disarm on sensitive login path.");
} finally {
  await context?.close();
  product.kill();
  await rm(harnessPath, { force: true });
  await rm(profilePath, { recursive: true, force: true, maxRetries: 3, retryDelay: 500 });
}
