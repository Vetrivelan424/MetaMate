import { randomUUID } from "node:crypto";

import express from "express";
import { z } from "zod";

import {
  demoLinkCreateSchema,
  expertSearchSchema,
  escalationRequestSchema,
  identifierSchema,
  invitationResponseSchema,
  presenceUpdateSchema,
  productRegistrationSchema,
  setAvailabilitySchema,
  expertiseSchema,
  workerPairingRequestSchema,
  workerPairingResponseSchema,
} from "@metamate/shared";
import type { ApiErrorCode, ApiResponse } from "@metamate/shared";

import type { Database } from "./database/client.js";
import { AgentBrowserService, type AgentWorkerGateway } from "./modules/agent/agent-browser-service.js";
import { AuthError, AuthService } from "./modules/auth/auth-service.js";
import { ExpertError, ExpertService } from "./modules/calendar/expert-service.js";
import { InvitationError, InvitationService } from "./modules/handover/invitation-service.js";
import { WorkerError, WorkerService } from "./modules/workers/worker-service.js";
import { ProductError, ProductService } from "./modules/products/product-service.js";
import { SessionError, SessionService } from "./modules/sessions/session-service.js";

const loginSchema = z.strictObject({
  workspaceId: z.string().min(1).max(128),
  email: z.email(),
  password: z.string().min(12).max(256),
});
const startSessionSchema = z.strictObject({
  slug: z.string().min(1).max(128),
  participantId: z.uuid(),
  consent: z.literal(true),
});
const prospectTokenSchema = z.strictObject({
  role: z.literal("prospect"), slug: z.string().min(1).max(128), participantId: z.uuid(),
});
const workerTokenSchema = z.strictObject({
  role: z.literal("worker"), workspaceId: z.string().min(1), workerId: z.uuid(),
});
const sessionTokenSchema = z.discriminatedUnion("role", [prospectTokenSchema, workerTokenSchema]);

const bearerToken = (authorization: string | undefined): string => {
  if (!authorization?.startsWith("Bearer ")) {
    throw new AuthError("AUTHENTICATION_REQUIRED", "Bearer token required");
  }
  const token = authorization.slice("Bearer ".length).trim();
  if (!token) {
    throw new AuthError("AUTHENTICATION_REQUIRED", "Bearer token required");
  }
  return token;
};

const publicErrorCode = (error: unknown): ApiErrorCode => {
  if (error instanceof z.ZodError) return "VALIDATION_ERROR";
  if (error instanceof AuthError) {
    if (error.code === "FORBIDDEN") return "FORBIDDEN";
    return "AUTHENTICATION_REQUIRED";
  }
  if (error instanceof WorkerError) return error.code;
  if (error instanceof ProductError) return error.code;
  if (error instanceof SessionError) return error.code;
  if (error instanceof ExpertError) return error.code;
  if (error instanceof InvitationError) return error.code;
  return "INTERNAL_ERROR";
};

export const createApp = (db: Database, sessions?: SessionService, invitations?: InvitationService,
  allowedOrigins: string[] = [], agentGateway?: AgentWorkerGateway) => {
  const app = express();
  const auth = new AuthService(db);
  const agentBrowser = agentGateway ? new AgentBrowserService(db, auth, agentGateway) : undefined;
  const workers = new WorkerService(db, auth);
  const products = new ProductService(db);
  const experts = new ExpertService(db);
  const admin = async (authorization: string | undefined) => {
    const principal = await auth.authenticateBearer(bearerToken(authorization));
    if (principal.kind !== "user" || principal.role !== "admin") {
      throw new AuthError("FORBIDDEN", "Administrator access required");
    }
    return principal;
  };
  app.disable("x-powered-by");
  app.use((request, response, next) => {
    const origin = request.header("origin");
    if (origin && allowedOrigins.includes(origin)) {
      response.set("Access-Control-Allow-Origin", origin);
      response.vary("Origin");
      response.set("Access-Control-Allow-Methods", "GET,POST,PATCH,PUT,OPTIONS");
      response.set("Access-Control-Allow-Headers", "Authorization,Content-Type");
    }
    if (request.method === "OPTIONS") {
      response.sendStatus(origin && allowedOrigins.includes(origin) ? 204 : 403);
      return;
    }
    next();
  });
  app.use(express.json({ limit: "64kb" }));

  app.get("/health", (_request, response) => {
    response.json({ success: true, data: { status: "ok" } });
  });

  app.post("/api/v1/auth/login", async (request, response, next) => {
    try {
      const credentials = loginSchema.parse(request.body);
      const session = await auth.login(credentials);
      response.json({ success: true, data: session });
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/v1/auth/me", async (request, response, next) => {
    try {
      const principal = await auth.authenticateBearer(
        bearerToken(request.header("authorization")),
      );
      response.json({ success: true, data: principal });
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/v1/auth/logout", async (request, response, next) => {
    try {
      const token = bearerToken(request.header("authorization"));
      await auth.authenticateBearer(token);
      await auth.logout(token);
      response.json({ success: true, data: { loggedOut: true } });
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/v1/workers/pair", async (request, response, next) => {
    try {
      const principal = await admin(request.header("authorization"));
      const input = workerPairingRequestSchema.parse(request.body);
      const paired = await workers.pair(principal.workspaceId, input);
      response.set("Cache-Control", "no-store");
      response.status(201).json({ success: true, data: workerPairingResponseSchema.parse(paired) });
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/v1/products", async (request, response, next) => {
    try {
      const principal = await admin(request.header("authorization"));
      const input = productRegistrationSchema.parse(request.body);
      response.status(201).json({ success: true, data: await products.register(principal.workspaceId, input) });
    } catch (error) { next(error); }
  });

  app.get("/api/v1/products/:id", async (request, response, next) => {
    try {
      const principal = await admin(request.header("authorization"));
      const id = identifierSchema.parse(request.params.id);
      response.json({ success: true, data: await products.get(principal.workspaceId, id) });
    } catch (error) { next(error); }
  });

  app.get("/api/v1/products/:id/readiness", async (request, response, next) => {
    try {
      const principal = await admin(request.header("authorization"));
      const id = identifierSchema.parse(request.params.id);
      response.json({ success: true, data: await products.readiness(principal.workspaceId, id) });
    } catch (error) { next(error); }
  });

  app.post("/api/v1/demo-links", async (request, response, next) => {
    try {
      const principal = await admin(request.header("authorization"));
      const input = demoLinkCreateSchema.parse(request.body);
      response.set("Cache-Control", "no-store");
      response.status(201).json({ success: true, data: await products.createLink(principal.workspaceId, input.productId) });
    } catch (error) { next(error); }
  });

  app.get("/api/v1/demo-links/:slug", async (request, response, next) => {
    try {
      response.set("Cache-Control", "no-store");
      const slug = z.string().max(128).parse(request.params.slug);
      response.json({ success: true, data: await products.resolveLink(slug) });
    } catch (error) { next(error); }
  });

  app.post("/api/v1/demo-links/:id/revoke", async (request, response, next) => {
    try {
      const principal = await admin(request.header("authorization"));
      const id = identifierSchema.parse(request.params.id);
      await products.revokeLink(principal.workspaceId, id);
      response.json({ success: true, data: { revoked: true } });
    } catch (error) { next(error); }
  });

  app.post("/api/v1/sessions", async (request, response, next) => {
    try {
      if (!sessions) throw new SessionError("INVALID_STATE", "Live demo service unavailable");
      const input = startSessionSchema.parse(request.body);
      response.set("Cache-Control", "no-store");
      response.status(201).json({ success: true, data: await sessions.start(input.slug, input.participantId) });
    } catch (error) { next(error); }
  });

  app.get("/api/v1/sessions/:id", async (request, response, next) => {
    try {
      if (!sessions) throw new SessionError("INVALID_STATE", "Live demo service unavailable");
      const id = identifierSchema.parse(request.params.id);
      const slug = bearerToken(request.header("authorization"));
      response.set("Cache-Control", "no-store");
      response.json({ success: true, data: await sessions.guestStatus(id, slug) });
    } catch (error) { next(error); }
  });

  app.post("/api/v1/sessions/:id/token", async (request, response, next) => {
    try {
      if (!sessions) throw new SessionError("INVALID_STATE", "Live demo service unavailable");
      const id = identifierSchema.parse(request.params.id);
      const input = sessionTokenSchema.parse(request.body);
      let token: string;
      if (input.role === "prospect") {
        token = await sessions.prospectToken(id, input.slug, input.participantId);
      } else {
        const workerToken = bearerToken(request.header("authorization"));
        await workers.authenticate(workerToken, input.workerId, input.workspaceId);
        token = await sessions.workerToken(id, input.workspaceId, input.workerId);
      }
      response.set("Cache-Control", "no-store");
      response.json({ success: true, data: { token } });
    } catch (error) { next(error); }
  });

  app.get("/api/v1/agent/sessions/:id/snapshot", async (request, response, next) => {
    try {
      if (!agentBrowser) throw new SessionError("INVALID_STATE", "Agent browser gateway unavailable");
      const id = identifierSchema.parse(request.params.id);
      const token = bearerToken(request.header("authorization"));
      response.set("Cache-Control", "no-store");
      response.json({ success: true, data: await agentBrowser.snapshot(id, token) });
    } catch (error) { next(error); }
  });

  app.post("/api/v1/agent/sessions/:id/commands", async (request, response, next) => {
    try {
      if (!agentBrowser) throw new SessionError("INVALID_STATE", "Agent browser gateway unavailable");
      const id = identifierSchema.parse(request.params.id);
      const token = bearerToken(request.header("authorization"));
      response.set("Cache-Control", "no-store");
      response.json({ success: true, data: await agentBrowser.execute(id, token, request.body) });
    } catch (error) { next(error); }
  });

  app.get("/api/v1/employees", async (request, response, next) => {
    try {
      const principal = await admin(request.header("authorization"));
      response.json({ success: true, data: await experts.listEmployees(principal.workspaceId) });
    } catch (error) { next(error); }
  });

  app.patch("/api/v1/employees/:id/presence", async (request, response, next) => {
    try {
      const principal = await admin(request.header("authorization"));
      const id = identifierSchema.parse(request.params.id);
      const input = presenceUpdateSchema.parse(request.body);
      response.json({ success: true, data: await experts.setPresence(principal.workspaceId, id, input.presence) });
    } catch (error) { next(error); }
  });

  app.put("/api/v1/employees/:id/availability", async (request, response, next) => {
    try {
      const principal = await admin(request.header("authorization"));
      const id = identifierSchema.parse(request.params.id);
      const input = setAvailabilitySchema.parse(request.body);
      response.json({ success: true, data: await experts.setAvailability(principal.workspaceId, id, input.windows) });
    } catch (error) { next(error); }
  });

  app.get("/api/v1/experts/available", async (request, response, next) => {
    try {
      const principal = await admin(request.header("authorization"));
      const query = expertSearchSchema.parse(request.query);
      response.json({ success: true, data: {
        experts: await experts.available(principal.workspaceId, query),
      } });
    } catch (error) { next(error); }
  });

  app.get("/api/v1/calendar/slots", async (request, response, next) => {
    try {
      const principal = await admin(request.header("authorization"));
      const query = z.strictObject({
        expertise: expertiseSchema,
        fromUtc: z.iso.datetime({ offset: false }),
        toUtc: z.iso.datetime({ offset: false }),
      }).parse(request.query);
      response.json({ success: true, data: await experts.slots(
        principal.workspaceId, query.expertise, query.fromUtc, query.toUtc,
      ) });
    } catch (error) { next(error); }
  });

  app.post("/api/v1/sessions/:id/escalate", async (request, response, next) => {
    try {
      if (!invitations) throw new InvitationError("INVALID_STATE", "Expert invitations unavailable");
      const id = identifierSchema.parse(request.params.id);
      const input = escalationRequestSchema.parse(request.body);
      response.status(201).json({ success: true, data: await invitations.escalate(id, input) });
    } catch (error) { next(error); }
  });

  app.get("/api/v1/sessions/:id/invitations", async (request, response, next) => {
    try {
      if (!invitations) throw new InvitationError("INVALID_STATE", "Expert invitations unavailable");
      const id = identifierSchema.parse(request.params.id);
      const slug = bearerToken(request.header("authorization"));
      response.set("Cache-Control", "no-store");
      response.json({ success: true, data: await invitations.guestStatus(id, slug) });
    } catch (error) { next(error); }
  });

  app.get("/api/v1/invitations", async (request, response, next) => {
    try {
      if (!invitations) throw new InvitationError("INVALID_STATE", "Expert invitations unavailable");
      const principal = await auth.authenticateBearer(bearerToken(request.header("authorization")));
      if (principal.kind !== "user" || principal.role !== "employee") {
        throw new AuthError("FORBIDDEN", "Employee access required");
      }
      response.set("Cache-Control", "no-store");
      response.json({ success: true, data: await invitations.listForEmployee(principal.workspaceId, principal.userId) });
    } catch (error) { next(error); }
  });

  app.post("/api/v1/invitations/:id/respond", async (request, response, next) => {
    try {
      if (!invitations) throw new InvitationError("INVALID_STATE", "Expert invitations unavailable");
      const principal = await auth.authenticateBearer(bearerToken(request.header("authorization")));
      if (principal.kind !== "user" || principal.role !== "employee") {
        throw new AuthError("FORBIDDEN", "Employee access required");
      }
      const id = identifierSchema.parse(request.params.id);
      const input = invitationResponseSchema.parse(request.body);
      response.set("Cache-Control", "no-store");
      response.json({ success: true, data: await invitations.respond(id, principal.workspaceId, principal.userId, input.decision) });
    } catch (error) { next(error); }
  });

  app.post("/api/v1/invitations/:id/verify-join", async (request, response, next) => {
    try {
      if (!invitations) throw new InvitationError("INVALID_STATE", "Expert invitations unavailable");
      const principal = await auth.authenticateBearer(bearerToken(request.header("authorization")));
      if (principal.kind !== "user" || principal.role !== "employee") {
        throw new AuthError("FORBIDDEN", "Employee access required");
      }
      const id = identifierSchema.parse(request.params.id);
      response.json({ success: true, data: await invitations.verifyJoined(id, principal.workspaceId, principal.userId) });
    } catch (error) { next(error); }
  });

  app.use((error: unknown, _request: express.Request, response: express.Response, next: express.NextFunction) => {
    void next;
    const code = publicErrorCode(error);
    const status =
      code === "VALIDATION_ERROR"
        ? 400
        : code === "FORBIDDEN"
          ? 403
          : code === "NOT_FOUND"
            ? 404
            : code === "INVALID_STATE" || code === "WORKER_UNAVAILABLE" || code === "RESOURCE_CONFLICT"
              ? 409
          : code === "INTERNAL_ERROR"
            ? 500
            : 401;
    const message =
      error instanceof AuthError || error instanceof WorkerError || error instanceof ProductError || error instanceof SessionError || error instanceof ExpertError || error instanceof InvitationError || error instanceof z.ZodError
        ? error.message
        : "An internal error occurred";
    const body: ApiResponse<never> = {
      success: false,
      error: { code, message, requestId: randomUUID() },
    };
    response.status(status).json(body);
  });

  return { app, auth, workers, products, experts };
};
