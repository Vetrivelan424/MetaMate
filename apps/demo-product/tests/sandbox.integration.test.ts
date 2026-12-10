import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";

import { eq } from "drizzle-orm";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createApp } from "../src/app.js";
import { createDatabase, runMigrations } from "../src/database.js";
import { shipments } from "../src/schema.js";
import { seedSandbox } from "../src/seed.js";

describe("C02 functional LogiFlow sandbox", () => {
  let database: ReturnType<typeof createDatabase>;
  let app: ReturnType<typeof createApp>;
  let password: string;

  beforeEach(async () => {
    database = createDatabase(":memory:");
    await runMigrations(database.db);
    password = randomBytes(24).toString("hex");
    await seedSandbox(database.db, { email: "operator@example.test", password });
    app = createApp(database.db);
  });

  afterEach(() => { database.close(); });

  it("requires real login, filters stored shipments, opens details and revokes logout", async () => {
    expect((await request(app).get("/shipments")).status).toBe(303);
    expect((await request(app).get("/login")).text).toContain('type="password"');
    expect((await request(app).post("/login").type("form").send({
      email: "operator@example.test", password: "incorrect",
    })).status).toBe(401);

    const login = await request(app).post("/login").type("form").send({
      email: "operator@example.test", password,
    });
    expect(login.status).toBe(303);
    const setCookie: unknown = login.headers["set-cookie"];
    const cookie = Array.isArray(setCookie) ? (setCookie[0] as string | undefined) : setCookie;
    if (typeof cookie !== "string") throw new Error("Login cookie missing");
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("SameSite=Strict");

    const list = await request(app).get("/shipments").set("cookie", cookie);
    expect(list.status).toBe(200);
    expect(list.text).toContain("LF-1001");
    expect(list.text).toContain("LF-1005");
    const filtered = await request(app).get("/shipments?status=delayed").set("cookie", cookie);
    expect(filtered.status).toBe(200);
    expect(filtered.text).toContain("LF-1002");
    expect(filtered.text).toContain("LF-1005");
    expect(filtered.text).not.toContain("LF-1001");
    expect((await request(app).get("/shipments?status=unknown").set("cookie", cookie)).status).toBe(400);

    const shipment = await database.db.select().from(shipments)
      .where(eq(shipments.reference, "LF-1002")).get();
    expect(shipment).toBeDefined();
    const detail = await request(app).get(`/shipments/${shipment?.id ?? "missing"}`).set("cookie", cookie);
    expect(detail.status).toBe(200);
    expect(detail.text).toContain("Bluebird Foods");
    expect(detail.text).toContain("Delayed");

    const report = await request(app).get("/reports").set("cookie", cookie);
    expect(report.status).toBe(200);
    expect(report.text).toContain("Review delayed shipments");
    expect((await request(app).post("/logout").set("cookie", cookie)).status).toBe(303);
    expect((await request(app).get("/shipments").set("cookie", cookie)).status).toBe(303);
  });

  it("idempotently seeds persistent records and does not rotate an existing password", async () => {
    await seedSandbox(database.db, { email: "operator@example.test", password: randomBytes(24).toString("hex") });
    expect(await database.db.select().from(shipments).all()).toHaveLength(6);
    expect((await request(app).post("/login").type("form").send({
      email: "operator@example.test", password,
    })).status).toBe(303);
  });

  it("retains fictional shipments after closing and reopening file-backed SQLite", async () => {
    const tempDirectory = mkdtempSync(join(tmpdir(), "metamate-logiflow-"));
    const dbPath = join(tempDirectory, "sandbox.db");
    let first: ReturnType<typeof createDatabase> | undefined;
    let reopened: ReturnType<typeof createDatabase> | undefined;
    try {
      first = createDatabase(dbPath);
      await runMigrations(first.db);
      await seedSandbox(first.db, {
        email: "persisted-operator@example.test", password: randomBytes(24).toString("hex"),
      });
      first.close();
      first = undefined;
      reopened = createDatabase(dbPath);
      expect(await reopened.db.select().from(shipments).all()).toHaveLength(6);
      expect((await reopened.db.select().from(shipments)
        .where(eq(shipments.reference, "LF-1002")).get())?.status).toBe("delayed");
    } finally {
      first?.close();
      reopened?.close();
      const resolved = resolve(tempDirectory);
      if (resolved.startsWith(`${resolve(tmpdir())}${sep}`) && resolved.split(sep).at(-1)?.startsWith("metamate-logiflow-")) {
        try {
          rmSync(resolved, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
        } catch (error) {
          const code = (error as NodeJS.ErrnoException).code;
          console.warn(`Temporary SQLite cleanup deferred after ${code ?? "unknown error"}.`);
        }
      }
    }
  });
});
