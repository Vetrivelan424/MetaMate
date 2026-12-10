import { sql } from "drizzle-orm";
import {
  index,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

const createdAt = text("created_at")
  .notNull()
  .default(sql`(CURRENT_TIMESTAMP)`);

export const workspaces = sqliteTable(
  "workspaces",
  {
    id: text("id").primaryKey(),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    createdAt,
  },
  (table) => [uniqueIndex("workspaces_slug_unique").on(table.slug)],
);

export const users = sqliteTable(
  "users",
  {
    id: text("id").primaryKey(),
    email: text("email").notNull(),
    passwordHash: text("password_hash").notNull(),
    displayName: text("display_name").notNull(),
    createdAt,
  },
  (table) => [uniqueIndex("users_email_unique").on(table.email)],
);

export const workspaceMembers = sqliteTable(
  "workspace_members",
  {
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: text("role", { enum: ["admin", "employee"] }).notNull(),
    createdAt,
  },
  (table) => [
    primaryKey({ columns: [table.workspaceId, table.userId] }),
    index("workspace_members_user_idx").on(table.userId),
  ],
);

export const employees = sqliteTable(
  "employees",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    userId: text("user_id").references(() => users.id, { onDelete: "set null" }),
    displayName: text("display_name").notNull(),
    email: text("email").notNull(),
    expertiseJson: text("expertise_json").notNull(),
    presence: text("presence", { enum: ["offline", "available", "busy"] })
      .notNull()
      .default("offline"),
    createdAt,
  },
  (table) => [
    uniqueIndex("employees_workspace_email_unique").on(table.workspaceId, table.email),
    index("employees_workspace_presence_idx").on(table.workspaceId, table.presence),
  ],
);

export const employeeAvailability = sqliteTable(
  "employee_availability",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    employeeId: text("employee_id").notNull().references(() => employees.id, { onDelete: "cascade" }),
    startUtc: text("start_utc").notNull(),
    endUtc: text("end_utc").notNull(),
    createdAt,
  },
  (table) => [index("employee_availability_employee_time_idx").on(table.employeeId, table.startUtc, table.endUtc)],
);

export const calendarBookings = sqliteTable(
  "calendar_bookings",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    employeeId: text("employee_id").notNull().references(() => employees.id),
    startUtc: text("start_utc").notNull(),
    endUtc: text("end_utc").notNull(),
    state: text("state", { enum: ["confirmed", "cancelled"] }).notNull().default("confirmed"),
    createdAt,
  },
  (table) => [index("calendar_bookings_employee_time_idx").on(table.employeeId, table.startUtc, table.endUtc)],
);

export const authSessions = sqliteTable(
  "auth_sessions",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    expiresAt: text("expires_at").notNull(),
    revokedAt: text("revoked_at"),
    createdAt,
  },
  (table) => [
    uniqueIndex("auth_sessions_token_hash_unique").on(table.tokenHash),
    index("auth_sessions_workspace_user_idx").on(table.workspaceId, table.userId),
  ],
);

export const servicePrincipals = sqliteTable(
  "service_principals",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    tokenHash: text("token_hash").notNull(),
    scopesJson: text("scopes_json").notNull(),
    expiresAt: text("expires_at").notNull(),
    revokedAt: text("revoked_at"),
    createdAt,
  },
  (table) => [
    uniqueIndex("service_principals_token_hash_unique").on(table.tokenHash),
    index("service_principals_workspace_idx").on(table.workspaceId),
  ],
);

export const browserWorkers = sqliteTable(
  "browser_workers",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    productId: text("product_id").notNull(),
    authorizedOrigin: text("authorized_origin").notNull(),
    servicePrincipalId: text("service_principal_id").notNull().references(() => servicePrincipals.id),
    state: text("state", { enum: ["offline", "idle", "reserved", "authenticating", "ready", "busy", "resetting", "error"] }).notNull().default("offline"),
    leaseExpiresAt: text("lease_expires_at"),
    lastHeartbeatAt: text("last_heartbeat_at"),
    createdAt,
  },
  (table) => [
    index("browser_workers_workspace_idx").on(table.workspaceId),
    uniqueIndex("browser_workers_principal_unique").on(table.servicePrincipalId),
  ],
);

export const products = sqliteTable(
  "products",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    createdAt,
  },
  (table) => [index("products_workspace_idx").on(table.workspaceId)],
);

export const productDomains = sqliteTable(
  "product_domains",
  {
    id: text("id").primaryKey(),
    productId: text("product_id").notNull().references(() => products.id, { onDelete: "cascade" }),
    origin: text("origin").notNull(),
    createdAt,
  },
  (table) => [uniqueIndex("product_domains_product_origin_unique").on(table.productId, table.origin)],
);

export const demoLinks = sqliteTable(
  "demo_links",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    productId: text("product_id").notNull().references(() => products.id, { onDelete: "cascade" }),
    slugHash: text("slug_hash").notNull(),
    expiresAt: text("expires_at").notNull(),
    revokedAt: text("revoked_at"),
    createdAt,
  },
  (table) => [
    uniqueIndex("demo_links_slug_hash_unique").on(table.slugHash),
    index("demo_links_workspace_product_idx").on(table.workspaceId, table.productId),
  ],
);

export const demoSessions = sqliteTable(
  "demo_sessions",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    productId: text("product_id").notNull().references(() => products.id),
    linkId: text("link_id").notNull().references(() => demoLinks.id),
    workerId: text("worker_id").notNull().references(() => browserWorkers.id),
    roomName: text("room_name").notNull(),
    state: text("state", { enum: ["preparing", "live", "completing", "completed", "failed", "cancelled"] })
      .notNull().default("preparing"),
    failureCode: text("failure_code"),
    createdAt,
  },
  (table) => [
    uniqueIndex("demo_sessions_room_name_unique").on(table.roomName),
    index("demo_sessions_workspace_product_idx").on(table.workspaceId, table.productId),
    index("demo_sessions_worker_state_idx").on(table.workerId, table.state),
  ],
);

export const expertInvitations = sqliteTable(
  "expert_invitations",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id").notNull().references(() => workspaces.id, { onDelete: "cascade" }),
    sessionId: text("session_id").notNull().references(() => demoSessions.id, { onDelete: "cascade" }),
    employeeId: text("employee_id").notNull().references(() => employees.id),
    expertise: text("expertise").notNull(),
    question: text("question").notNull(),
    state: text("state", { enum: ["invited", "accepted", "joined", "declined", "expired"] })
      .notNull().default("invited"),
    expiresAt: text("expires_at").notNull(),
    respondedAt: text("responded_at"),
    joinedAt: text("joined_at"),
    createdAt,
  },
  (table) => [
    index("expert_invitations_session_state_idx").on(table.sessionId, table.state),
    index("expert_invitations_employee_state_idx").on(table.employeeId, table.state),
  ],
);
