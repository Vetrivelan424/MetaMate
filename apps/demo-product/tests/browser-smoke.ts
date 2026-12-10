import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

import { chromium } from "playwright-core";

import { createApp } from "../src/app.js";
import { createDatabase, runMigrations } from "../src/database.js";
import { seedSandbox } from "../src/seed.js";

const email = "browser-operator@example.test";
const password = randomBytes(24).toString("hex");
const database = createDatabase(":memory:");
await runMigrations(database.db);
await seedSandbox(database.db, { email, password });
const server = createServer(createApp(database.db));
await new Promise<void>((resolve) => { server.listen(0, "127.0.0.1", resolve); });
const address = server.address() as AddressInfo;
const baseUrl = `http://127.0.0.1:${String(address.port)}`;

let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
try {
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const page = await browser.newPage();
  await page.goto(`${baseUrl}/shipments`);
  assert.equal(new URL(page.url()).pathname, "/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL("**/shipments");
  assert.equal(await page.locator("tbody tr").count(), 6);

  await page.getByLabel("Status filter").selectOption("delayed");
  await page.getByRole("button", { name: "Apply filter" }).click();
  await page.waitForURL("**/shipments?status=delayed");
  assert.equal(await page.locator("tbody tr").count(), 2);
  assert.match(await page.locator("tbody").innerText(), /LF-1002/);
  assert.doesNotMatch(await page.locator("tbody").innerText(), /LF-1001/);
  mkdirSync("test-results", { recursive: true });
  await page.screenshot({ path: "test-results/logiflow-delayed-filter.png", fullPage: true });

  await page.getByRole("link", { name: "LF-1002" }).click();
  assert.match(await page.locator("main").innerText(), /Bluebird Foods/);
  await page.getByRole("link", { name: "Reports" }).click();
  assert.match(await page.locator("main").innerText(), /Shipment status/);
  await page.getByRole("link", { name: "Review delayed shipments" }).click();
  assert.equal(await page.locator("tbody tr").count(), 2);
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.waitForURL("**/login");
  console.log("LogiFlow real Chrome smoke passed: login, filter, detail, report, logout.");
} finally {
  await browser?.close();
  await new Promise<void>((resolve) => { server.close(() => { resolve(); }); });
  database.close();
}
