import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { chromium } from "playwright-core";

const extensionPath = fileURLToPath(new URL("../dist/", import.meta.url));
const profilePath = await mkdtemp(join(tmpdir(), "metamate-extension-smoke-"));
let context;
try {
  context = await chromium.launchPersistentContext(profilePath, {
    channel: "chrome",
    headless: true,
    args: [`--disable-extensions-except=${extensionPath}`, `--load-extension=${extensionPath}`],
  });
  const serviceWorker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker", { timeout: 15_000 });
  const manifest = await serviceWorker.evaluate(() => chrome.runtime.getManifest());
  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.name, "MetaMate Worker Preview");
  assert.equal(manifest.background?.service_worker, "background.js");
  console.log("MV3 Chrome load passed: service worker and manifest are active.");
} finally {
  await context?.close();
  await rm(profilePath, { recursive: true, force: true, maxRetries: 3, retryDelay: 500 });
}
