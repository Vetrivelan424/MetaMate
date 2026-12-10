import { randomBytes, randomUUID, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

import { eq } from "drizzle-orm";

import type { Database } from "./database.js";
import { sandboxUsers, shipments } from "./schema.js";

const scrypt = promisify(scryptCallback);

export const hashPassword = async (password: string): Promise<string> => {
  const salt = randomBytes(16);
  const derived = await scrypt(password, salt, 64) as Buffer;
  return `${salt.toString("hex")}:${derived.toString("hex")}`;
};

export const verifyPassword = async (password: string, stored: string): Promise<boolean> => {
  const [saltHex, hashHex] = stored.split(":");
  if (!saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, "hex");
  const actual = await scrypt(password, Buffer.from(saltHex, "hex"), expected.length) as Buffer;
  return expected.length === actual.length && timingSafeEqual(actual, expected);
};

const sampleShipments = [
  { reference: "LF-1001", customer: "Northstar Retail", origin: "Chennai", destination: "Bengaluru", status: "in_transit" as const, etaDays: 2 },
  { reference: "LF-1002", customer: "Bluebird Foods", origin: "Mumbai", destination: "Pune", status: "delayed" as const, etaDays: 3 },
  { reference: "LF-1003", customer: "Summit Tools", origin: "Delhi", destination: "Jaipur", status: "delivered" as const, etaDays: -1 },
  { reference: "LF-1004", customer: "Cedar Home", origin: "Hyderabad", destination: "Chennai", status: "in_transit" as const, etaDays: 1 },
  { reference: "LF-1005", customer: "Maple Labs", origin: "Kolkata", destination: "Ranchi", status: "delayed" as const, etaDays: 4 },
  { reference: "LF-1006", customer: "Harbor Supply", origin: "Kochi", destination: "Mysuru", status: "delivered" as const, etaDays: -2 },
];

export const seedSandbox = async (db: Database, input: { email: string; password: string }): Promise<void> => {
  const email = input.email.trim().toLowerCase();
  if (!email || input.password.length < 12) throw new Error("Sandbox email and password (12+ characters) required");
  const existingUser = await db.select({ id: sandboxUsers.id }).from(sandboxUsers)
    .where(eq(sandboxUsers.email, email)).get();
  if (!existingUser) {
    await db.insert(sandboxUsers).values({
      id: randomUUID(), email, displayName: "Sandbox Operator",
      passwordHash: await hashPassword(input.password),
    }).run();
  }
  for (const [index, shipment] of sampleShipments.entries()) {
    const existing = await db.select({ id: shipments.id }).from(shipments)
      .where(eq(shipments.reference, shipment.reference)).get();
    if (existing) continue;
    await db.insert(shipments).values({
      id: randomUUID(), reference: shipment.reference, customer: shipment.customer,
      origin: shipment.origin, destination: shipment.destination, status: shipment.status,
      etaUtc: new Date(Date.now() + shipment.etaDays * 86_400_000).toISOString(),
      updatedAt: new Date(Date.now() - index * 3_600_000).toISOString(),
    }).run();
  }
};
