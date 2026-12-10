import { createHash, randomBytes, randomUUID } from "node:crypto";

import { and, eq, gt } from "drizzle-orm";
import express from "express";
import { z } from "zod";

import type { Database } from "./database.js";
import { sandboxSessions, sandboxUsers, shipments } from "./schema.js";
import { verifyPassword } from "./seed.js";

const credentialsSchema = z.strictObject({ email: z.email(), password: z.string().min(1).max(256) });
const statusSchema = z.enum(["all", "in_transit", "delayed", "delivered"]);
type Shipment = typeof shipments.$inferSelect;

const escapeHtml = (value: string): string => value.replace(/[&<>"']/g, (character) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[character] ?? character);

const statusLabel = (status: Shipment["status"]): string => ({
  in_transit: "In transit", delayed: "Delayed", delivered: "Delivered",
})[status];

const page = (title: string, content: string, authenticated = false): string => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(title)} · LogiFlow Sandbox</title><style>
:root{font-family:Inter,ui-sans-serif,system-ui,-apple-system,Segoe UI,sans-serif;color:#17112e;background:#f8fafc}
*{box-sizing:border-box}body{margin:0}a{color:#5b21b6;text-decoration:none}a:hover{text-decoration:underline}
.shell{max-width:1120px;margin:auto;padding:28px 24px}.top{display:flex;align-items:center;justify-content:space-between;gap:16px;border-bottom:1px solid #e2e8f0;background:white}.brand{font-size:22px;font-weight:800;color:#17112e}.brand span{color:#7c3aed}.nav{display:flex;align-items:center;gap:20px}.nav a{font-weight:600}.muted{color:#64748b}.eyebrow{font-size:12px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:#7c3aed}.card{background:white;border:1px solid #e2e8f0;border-radius:16px;padding:24px;box-shadow:0 10px 30px #17112e0a}.hero{margin:28px 0 20px}h1{font-size:34px;line-height:1.2;margin:8px 0}h2{font-size:20px;margin:0 0 16px}.grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px;margin:18px 0 24px}.metric{font-size:30px;font-weight:800;margin-top:8px}.filters{display:flex;align-items:end;gap:12px;margin:20px 0}.filters label,.login label{display:grid;gap:8px;font-weight:600}.filters select,.login input{font:inherit;border:1px solid #cbd5e1;border-radius:8px;padding:10px 12px;background:white;min-width:200px}.button{font:inherit;border:0;border-radius:8px;background:#7c3aed;color:white;padding:11px 17px;font-weight:700;cursor:pointer}.button:hover{background:#6d28d9}.button.secondary{background:#e9d5ff;color:#4c1d95}table{border-collapse:collapse;width:100%;background:white}th,td{padding:14px 16px;text-align:left;border-bottom:1px solid #e2e8f0}th{font-size:12px;text-transform:uppercase;letter-spacing:.08em;color:#64748b}tr:last-child td{border:0}.badge{display:inline-block;padding:5px 10px;border-radius:99px;font-size:12px;font-weight:700;background:#dbeafe;color:#1e40af}.badge.delayed{background:#fef3c7;color:#92400e}.badge.delivered{background:#ccfbf1;color:#115e59}.login{max-width:430px;margin:8vh auto;display:grid;gap:18px}.error{border-radius:8px;padding:12px;background:#fef2f2;color:#991b1b}.details{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:22px}.details dt{color:#64748b;font-size:13px}.details dd{font-weight:700;margin:6px 0 0}.empty{padding:36px;text-align:center}.footer{margin:26px 0;color:#64748b;font-size:13px}
@media(max-width:700px){.top,.nav{flex-wrap:wrap}.grid,.details{grid-template-columns:1fr}.filters{align-items:stretch;flex-direction:column}table{display:block;overflow-x:auto}}
</style></head><body><header class="top"><div class="shell" style="display:flex;justify-content:space-between;align-items:center;gap:18px;width:100%;flex-wrap:wrap"><a class="brand" href="/shipments">Logi<span>Flow</span></a>${authenticated ? '<nav class="nav" aria-label="Primary"><a href="/shipments">Shipments</a><a href="/reports">Reports</a><form method="post" action="/logout"><button class="button secondary" type="submit">Sign out</button></form></nav>' : ""}</div></header><main class="shell">${content}<p class="footer">Fictional LogiFlow sandbox · synthetic shipment data only</p></main></body></html>`;

const metric = (label: string, value: number): string => `<div class="card"><div class="muted">${escapeHtml(label)}</div><div class="metric">${String(value)}</div></div>`;

const shipmentRows = (items: Shipment[]): string => items.map((shipment) => `<tr>
<td><a href="/shipments/${encodeURIComponent(shipment.id)}">${escapeHtml(shipment.reference)}</a></td>
<td>${escapeHtml(shipment.customer)}</td><td>${escapeHtml(shipment.origin)} → ${escapeHtml(shipment.destination)}</td>
<td><span class="badge ${shipment.status}">${statusLabel(shipment.status)}</span></td>
<td>${escapeHtml(new Date(shipment.etaUtc).toLocaleDateString("en-IN", { timeZone: "UTC" }))}</td></tr>`).join("");

export const createApp = (db: Database, secureCookies = false) => {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.urlencoded({ extended: false, limit: "8kb" }));
  app.use((_request, response, next) => { response.set("Cache-Control", "no-store"); next(); });

  const currentUser = async (cookieHeader: string | undefined) => {
    const token = cookieHeader?.split(";").map((part) => part.trim())
      .find((part) => part.startsWith("logiflow_session="))?.slice("logiflow_session=".length);
    if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) return undefined;
    return db.select({ id: sandboxUsers.id, displayName: sandboxUsers.displayName, sessionId: sandboxSessions.id })
      .from(sandboxSessions).innerJoin(sandboxUsers, eq(sandboxUsers.id, sandboxSessions.userId))
      .where(and(
        eq(sandboxSessions.tokenHash, createHash("sha256").update(token).digest("hex")),
        gt(sandboxSessions.expiresAt, new Date().toISOString()),
      )).get();
  };

  const protectedPage: express.RequestHandler = (request, response, next) => {
    void currentUser(request.headers.cookie).then((user) => {
      if (!user) response.redirect(303, "/login");
      else { response.locals.user = user; next(); }
    }).catch(next);
  };

  app.get("/health", (_request, response) => { response.json({ status: "ok", sandbox: true }); });
  app.get("/", (_request, response) => { response.redirect(303, "/shipments"); });
  app.get("/login", (request, response) => {
    void currentUser(request.headers.cookie).then((user) => {
      if (user) { response.redirect(303, "/shipments"); return; }
      response.type("html").send(page("Sign in", `<div class="login card"><div class="eyebrow">Operator access</div><h1>Sign in to LogiFlow</h1><p class="muted">Use the approved local sandbox account. No production credentials.</p><form class="login" method="post" action="/login"><label>Email<input type="email" name="email" autocomplete="username" required></label><label>Password<input type="password" name="password" autocomplete="current-password" required></label><button class="button" type="submit">Sign in</button></form></div>`));
    }).catch(() => { response.status(500).send("Unable to load login"); });
  });
  app.post("/login", async (request, response) => {
    const credentials = credentialsSchema.safeParse(request.body);
    const user = credentials.success ? await db.select().from(sandboxUsers)
      .where(eq(sandboxUsers.email, credentials.data.email.toLowerCase())).get() : undefined;
    if (!user || !credentials.success || !(await verifyPassword(credentials.data.password, user.passwordHash))) {
      response.status(401).type("html").send(page("Sign in", '<div class="login card"><h1>Sign in</h1><p class="error" role="alert">Invalid email or password</p><a href="/login">Try again</a></div>'));
      return;
    }
    const token = randomBytes(32).toString("base64url");
    await db.insert(sandboxSessions).values({
      id: randomUUID(), userId: user.id,
      tokenHash: createHash("sha256").update(token).digest("hex"),
      expiresAt: new Date(Date.now() + 8 * 60 * 60 * 1_000).toISOString(),
    }).run();
    response.cookie("logiflow_session", token, {
      httpOnly: true, sameSite: "strict", secure: secureCookies, path: "/", maxAge: 8 * 60 * 60 * 1_000,
    });
    response.redirect(303, "/shipments");
  });

  app.post("/logout", protectedPage, async (request, response) => {
    const user = response.locals.user as { sessionId: string };
    await db.delete(sandboxSessions).where(eq(sandboxSessions.id, user.sessionId)).run();
    response.clearCookie("logiflow_session", { path: "/" });
    response.redirect(303, "/login");
  });

  app.get("/shipments", protectedPage, async (request, response) => {
    const parsed = statusSchema.safeParse(request.query.status ?? "all");
    if (!parsed.success) { response.status(400).send("Invalid status filter"); return; }
    const all = await db.select().from(shipments).orderBy(shipments.reference).all();
    const filtered = parsed.data === "all" ? all : all.filter((item) => item.status === parsed.data);
    const content = `<section class="hero"><div class="eyebrow">Operations overview</div><h1>Shipments</h1><p class="muted">Inspect real sandbox records and filter by their persisted status.</p></section>
<section class="grid" aria-label="Shipment counts">${metric("Total shipments", all.length)}${metric("Delayed", all.filter((item) => item.status === "delayed").length)}${metric("Delivered", all.filter((item) => item.status === "delivered").length)}</section>
<form class="filters" method="get" action="/shipments"><label for="status">Status filter<select id="status" name="status">${(["all", "in_transit", "delayed", "delivered"] as const).map((value) => `<option value="${value}"${parsed.data === value ? " selected" : ""}>${value === "all" ? "All statuses" : statusLabel(value)}</option>`).join("")}</select></label><button class="button" type="submit">Apply filter</button><a href="/shipments">Clear filter</a></form>
<section class="card" style="padding:0;overflow:hidden"><table><thead><tr><th>Reference</th><th>Customer</th><th>Route</th><th>Status</th><th>ETA (UTC)</th></tr></thead><tbody>${shipmentRows(filtered) || '<tr><td colspan="5" class="empty">No shipments match this filter.</td></tr>'}</tbody></table></section>`;
    response.type("html").send(page("Shipments", content, true));
  });

  app.get("/shipments/:id", protectedPage, async (request, response) => {
    const id = z.string().max(128).parse(request.params.id);
    const shipment = await db.select().from(shipments).where(eq(shipments.id, id)).get();
    if (!shipment) { response.status(404).send("Shipment not found"); return; }
    response.type("html").send(page(shipment.reference, `<section class="hero"><a href="/shipments">← All shipments</a><div class="eyebrow" style="margin-top:22px">Shipment detail</div><h1>${escapeHtml(shipment.reference)}</h1><span class="badge ${shipment.status}">${statusLabel(shipment.status)}</span></section><section class="card"><h2>Shipment information</h2><dl class="details"><div><dt>Customer</dt><dd>${escapeHtml(shipment.customer)}</dd></div><div><dt>Route</dt><dd>${escapeHtml(shipment.origin)} → ${escapeHtml(shipment.destination)}</dd></div><div><dt>ETA (UTC)</dt><dd>${escapeHtml(shipment.etaUtc)}</dd></div><div><dt>Last updated (UTC)</dt><dd>${escapeHtml(shipment.updatedAt)}</dd></div></dl></section>`, true));
  });

  app.get("/reports", protectedPage, async (_request, response) => {
    const all = await db.select().from(shipments).all();
    response.type("html").send(page("Reports", `<section class="hero"><div class="eyebrow">Operations report</div><h1>Shipment status</h1><p class="muted">Counts are calculated from persisted synthetic shipments.</p></section><section class="grid">${metric("In transit", all.filter((item) => item.status === "in_transit").length)}${metric("Delayed", all.filter((item) => item.status === "delayed").length)}${metric("Delivered", all.filter((item) => item.status === "delivered").length)}</section><a class="button" href="/shipments?status=delayed">Review delayed shipments</a>`, true));
  });

  return app;
};
