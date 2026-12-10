import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";

import { chromium } from "playwright-core";
import { preview } from "vite";

const server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
const address = server.httpServer.address();
if (!address || typeof address === "string") throw new Error("Vite preview did not open a TCP port");
const baseUrl = `http://127.0.0.1:${address.port}`;
let browser;
try {
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await page.goto(baseUrl);
  await page.getByRole("heading", { name: /Show the outcome/ }).waitFor();
  await mkdir("test-results", { recursive: true });
  await page.screenshot({ path: "test-results/overview.png", fullPage: true });
  assert.equal(await page.getByRole("link", { name: /Open Product Studio/ }).count(), 1);
  await page.getByRole("link", { name: /Open Product Studio/ }).click();
  await page.getByRole("heading", { name: "Prepare an authorized demo." }).waitFor();
  console.log("Web Chrome smoke passed: overview renders and Product Studio route navigates.");
} finally {
  await browser?.close();
  await new Promise((resolve) => { server.httpServer.close(resolve); });
}
