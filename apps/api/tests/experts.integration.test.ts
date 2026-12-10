import { randomUUID } from "node:crypto";

import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createApp } from "../src/app.js";
import { createDatabase } from "../src/database/client.js";
import { runMigrations } from "../src/database/migrate.js";
import { FICTIONAL_EMPLOYEE_ID, FICTIONAL_WORKSPACE_ID, seedFictionalWorkspace } from "../src/database/seed.js";
import { calendarBookings, employees, workspaces } from "../src/database/schema.js";

type DatabaseHandle = ReturnType<typeof createDatabase>;

describe("H01 persisted internal expert availability", () => {
  let database: DatabaseHandle;
  let api: ReturnType<typeof createApp>;
  let adminToken: string;

  const startUtc = "2030-01-01T09:00:00.000Z";
  const endUtc = "2030-01-01T11:00:00.000Z";
  const search = { expertise: "product", startUtc: "2030-01-01T09:30:00.000Z", endUtc: "2030-01-01T10:00:00.000Z" };

  beforeEach(async () => {
    database = createDatabase(":memory:");
    await runMigrations(database.db);
    await seedFictionalWorkspace(database.db);
    api = createApp(database.db);
    await api.auth.provisionWorkspaceUser({
      workspaceId: FICTIONAL_WORKSPACE_ID,
      email: "calendar-admin@example.test",
      password: "Valid-test-password-1!",
      displayName: "Calendar Admin",
      role: "admin",
    });
    adminToken = (await api.auth.login({
      workspaceId: FICTIONAL_WORKSPACE_ID,
      email: "calendar-admin@example.test",
      password: "Valid-test-password-1!",
    })).token;
  });

  afterEach(() => { database.close(); });

  it("selects only the right present expert inside a stored UTC window and excludes booking conflicts", async () => {
    const available = () => request(api.app).get("/api/v1/experts/available")
      .set("authorization", `Bearer ${adminToken}`).query(search);
    expect((await available()).body).toMatchObject({ data: { experts: [] } });
    expect((await request(api.app).patch(`/api/v1/employees/${FICTIONAL_EMPLOYEE_ID}/presence`)
      .set("authorization", `Bearer ${adminToken}`).send({ presence: "available" })).status).toBe(200);
    expect((await request(api.app).put(`/api/v1/employees/${FICTIONAL_EMPLOYEE_ID}/availability`)
      .set("authorization", `Bearer ${adminToken}`).send({ windows: [{ startUtc, endUtc }] })).status).toBe(200);
    await database.db.insert(employees).values({
      id: "employee_eli", workspaceId: FICTIONAL_WORKSPACE_ID,
      displayName: "Eli Chen", email: "eli.chen@example.test",
      expertiseJson: JSON.stringify(["technical"]), presence: "available",
    }).run();
    expect((await available()).body).toMatchObject({ data: { experts: [{ id: FICTIONAL_EMPLOYEE_ID }] } });
    expect((await request(api.app).get("/api/v1/experts/available")
      .set("authorization", `Bearer ${adminToken}`).query({ ...search, expertise: "technical" })).body)
      .toMatchObject({ data: { experts: [] } });

    await database.db.insert(calendarBookings).values({
      id: randomUUID(), workspaceId: FICTIONAL_WORKSPACE_ID, employeeId: FICTIONAL_EMPLOYEE_ID,
      startUtc: "2030-01-01T09:45:00.000Z", endUtc: "2030-01-01T10:15:00.000Z",
      state: "confirmed",
    }).run();
    expect((await available()).body).toMatchObject({ data: { experts: [] } });
    const slots = await request(api.app).get("/api/v1/calendar/slots")
      .set("authorization", `Bearer ${adminToken}`)
      .query({ expertise: "product", fromUtc: startUtc, toUtc: endUtc });
    expect(slots.status).toBe(200);
    expect((slots.body as { data: { startUtc: string }[] }).data.map((slot) => slot.startUtc))
      .toEqual(["2030-01-01T09:00:00.000Z", "2030-01-01T10:30:00.000Z"]);
  });

  it("rejects overlapping windows, invalid ranges and cross-tenant updates", async () => {
    const endpoint = `/api/v1/employees/${FICTIONAL_EMPLOYEE_ID}/availability`;
    expect((await request(api.app).put(endpoint).set("authorization", `Bearer ${adminToken}`)
      .send({ windows: [
        { startUtc, endUtc },
        { startUtc: "2030-01-01T10:00:00.000Z", endUtc: "2030-01-01T12:00:00.000Z" },
      ] })).status).toBe(409);
    expect((await request(api.app).put(endpoint).set("authorization", `Bearer ${adminToken}`)
      .send({ windows: [{ startUtc: endUtc, endUtc: startUtc }] })).status).toBe(400);
    expect((await request(api.app).get("/api/v1/experts/available").query(search)).status).toBe(401);
    await database.db.insert(workspaces).values({ id: "workspace_other", slug: "other-calendar", name: "Other" }).run();
    await api.auth.provisionWorkspaceUser({
      workspaceId: "workspace_other", email: "other-calendar@example.test",
      password: "Valid-test-password-1!", displayName: "Other", role: "admin",
    });
    const otherToken = (await api.auth.login({
      workspaceId: "workspace_other", email: "other-calendar@example.test", password: "Valid-test-password-1!",
    })).token;
    expect((await request(api.app).put(endpoint).set("authorization", `Bearer ${otherToken}`)
      .send({ windows: [{ startUtc, endUtc }] })).status).toBe(404);
    expect((await request(api.app).get("/api/v1/employees").set("authorization", `Bearer ${otherToken}`)).body)
      .toMatchObject({ data: [] });
  });
});
