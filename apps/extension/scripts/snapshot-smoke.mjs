import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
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
  const scope = {
    authorizedOrigin: baseUrl,
    sessionId: randomUUID(),
    productId: randomUUID(),
    workerId: randomUUID(),
  };
  await worker.evaluate((value) => chrome.storage.local.set({ observationScope: value }), scope);
  const page = await context.newPage();
  await page.goto(`${baseUrl}/login?token=${secret}`);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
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
  const first = pageSnapshotSchema.parse((await observe()).snapshot);
  const second = pageSnapshotSchema.parse((await observe()).snapshot);
  assert.ok(first.discoveredElements.some((element) => element.label === "Reports"));
  assert.ok(first.discoveredElements.some((element) => element.label === "Status filter"));
  assert.notEqual(first.snapshotId, second.snapshotId);
  assert.deepEqual(first.discoveredElements.map((element) => element.id), second.discoveredElements.map((element) => element.id));
  await worker.evaluate((value) => chrome.storage.local.set({ observationScope: value }), {
    ...scope, authorizedOrigin: `http://localhost:${port}`,
  });
  assert.equal((await observe()).code, "UNAUTHORIZED_ORIGIN");
  console.log("T03 Chrome smoke passed: real LogiFlow page, stable IDs, secret exclusion, origin rejection.");
} finally {
  await context?.close();
  product.kill();
  await rm(profilePath, { recursive: true, force: true, maxRetries: 3, retryDelay: 500 });
}
