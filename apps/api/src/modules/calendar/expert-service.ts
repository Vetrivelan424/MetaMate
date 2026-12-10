import { randomUUID } from "node:crypto";

import { and, eq, gt, gte, lte, lt } from "drizzle-orm";

import { expertiseSchema } from "@metamate/shared";
import type { AvailabilityWindow, ExpertSearch, Expertise } from "@metamate/shared";

import type { Database } from "../../database/client.js";
import { calendarBookings, employeeAvailability, employees } from "../../database/schema.js";

export class ExpertError extends Error {
  constructor(public readonly code: "NOT_FOUND" | "INVALID_STATE", message: string) {
    super(message);
    this.name = "ExpertError";
  }
}

export class ExpertService {
  constructor(private readonly db: Database) {}

  async listEmployees(workspaceId: string) {
    return this.db.select({
      id: employees.id, userId: employees.userId, displayName: employees.displayName, email: employees.email,
      expertiseJson: employees.expertiseJson, presence: employees.presence,
    }).from(employees).where(eq(employees.workspaceId, workspaceId)).orderBy(employees.displayName).all();
  }

  async setPresence(workspaceId: string, employeeId: string, presence: "offline" | "available" | "busy") {
    const result = await this.db.update(employees).set({ presence }).where(and(
      eq(employees.id, employeeId), eq(employees.workspaceId, workspaceId),
    )).run();
    if (result.rowsAffected !== 1) throw new ExpertError("NOT_FOUND", "Employee not found");
    return { employeeId, presence };
  }

  async setAvailability(workspaceId: string, employeeId: string, windows: AvailabilityWindow[]) {
    const employee = await this.db.select({ id: employees.id }).from(employees).where(and(
      eq(employees.id, employeeId), eq(employees.workspaceId, workspaceId),
    )).get();
    if (!employee) throw new ExpertError("NOT_FOUND", "Employee not found");
    const ordered = [...windows].sort((a, b) => a.startUtc.localeCompare(b.startUtc));
    for (let index = 1; index < ordered.length; index++) {
      const previous = ordered[index - 1];
      const current = ordered[index];
      if (previous && current && previous.endUtc > current.startUtc) {
        throw new ExpertError("INVALID_STATE", "Availability windows overlap");
      }
    }
    await this.db.transaction(async (transaction) => {
      await transaction.delete(employeeAvailability).where(and(
        eq(employeeAvailability.workspaceId, workspaceId),
        eq(employeeAvailability.employeeId, employeeId),
      )).run();
      if (ordered.length > 0) {
        await transaction.insert(employeeAvailability).values(ordered.map((window) => ({
          id: randomUUID(), workspaceId, employeeId,
          startUtc: window.startUtc, endUtc: window.endUtc,
        }))).run();
      }
    });
    return { employeeId, windows: ordered };
  }

  async available(workspaceId: string, query: ExpertSearch) {
    const candidates = await this.db.select().from(employees).where(and(
      eq(employees.workspaceId, workspaceId), eq(employees.presence, "available"),
    )).orderBy(employees.displayName).all();
    const available: { id: string; userId: string | null; displayName: string; expertise: Expertise[] }[] = [];
    for (const employee of candidates) {
      const expertise = expertiseSchema.array().parse(JSON.parse(employee.expertiseJson));
      if (!expertise.includes(query.expertise)) continue;
      const window = await this.db.select({ id: employeeAvailability.id }).from(employeeAvailability).where(and(
        eq(employeeAvailability.workspaceId, workspaceId),
        eq(employeeAvailability.employeeId, employee.id),
        lte(employeeAvailability.startUtc, query.startUtc),
        gte(employeeAvailability.endUtc, query.endUtc),
      )).get();
      if (!window) continue;
      const conflict = await this.db.select({ id: calendarBookings.id }).from(calendarBookings).where(and(
        eq(calendarBookings.workspaceId, workspaceId),
        eq(calendarBookings.employeeId, employee.id),
        eq(calendarBookings.state, "confirmed"),
        lt(calendarBookings.startUtc, query.endUtc),
        gt(calendarBookings.endUtc, query.startUtc),
      )).get();
      if (!conflict) available.push({ id: employee.id, userId: employee.userId, displayName: employee.displayName, expertise });
    }
    return available;
  }

  async bestAvailable(workspaceId: string, query: ExpertSearch) {
    return (await this.available(workspaceId, query))[0] ?? null;
  }

  async slots(workspaceId: string, expertise: Expertise, fromUtc: string, toUtc: string) {
    const start = Date.parse(fromUtc);
    const end = Date.parse(toUtc);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start || end - start > 7 * 86_400_000) {
      throw new ExpertError("INVALID_STATE", "Slot range must be within seven days");
    }
    const slotMs = 30 * 60_000;
    const results: { startUtc: string; endUtc: string; employeeId: string }[] = [];
    for (let timestamp = Math.ceil(start / slotMs) * slotMs; timestamp + slotMs <= end && results.length < 20; timestamp += slotMs) {
      const slotStart = new Date(timestamp).toISOString();
      const slotEnd = new Date(timestamp + slotMs).toISOString();
      const expert = await this.bestAvailable(workspaceId, { expertise, startUtc: slotStart, endUtc: slotEnd });
      if (expert) results.push({ startUtc: slotStart, endUtc: slotEnd, employeeId: expert.id });
    }
    return results;
  }
}
