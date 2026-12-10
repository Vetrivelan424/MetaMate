import { sql } from "drizzle-orm";
import { index, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

const createdAt = text("created_at").notNull().default(sql`(CURRENT_TIMESTAMP)`);

export const sandboxUsers = sqliteTable("sandbox_users", {
  id: text("id").primaryKey(),
  email: text("email").notNull(),
  passwordHash: text("password_hash").notNull(),
  displayName: text("display_name").notNull(),
  createdAt,
}, (table) => [uniqueIndex("sandbox_users_email_unique").on(table.email)]);

export const sandboxSessions = sqliteTable("sandbox_sessions", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => sandboxUsers.id, { onDelete: "cascade" }),
  tokenHash: text("token_hash").notNull(),
  expiresAt: text("expires_at").notNull(),
  createdAt,
}, (table) => [uniqueIndex("sandbox_sessions_token_hash_unique").on(table.tokenHash)]);

export const shipments = sqliteTable("shipments", {
  id: text("id").primaryKey(),
  reference: text("reference").notNull(),
  customer: text("customer").notNull(),
  origin: text("origin").notNull(),
  destination: text("destination").notNull(),
  status: text("status", { enum: ["in_transit", "delayed", "delivered"] }).notNull(),
  etaUtc: text("eta_utc").notNull(),
  updatedAt: text("updated_at").notNull(),
  createdAt,
}, (table) => [
  uniqueIndex("shipments_reference_unique").on(table.reference),
  index("shipments_status_idx").on(table.status),
]);
