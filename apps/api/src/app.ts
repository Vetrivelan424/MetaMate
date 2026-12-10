import { randomUUID } from "node:crypto";

import express from "express";
import { z } from "zod";

import { workerPairingRequestSchema, workerPairingResponseSchema } from "@metamate/shared";
import type { ApiErrorCode, ApiResponse } from "@metamate/shared";

import type { Database } from "./database/client.js";
import { AuthError, AuthService } from "./modules/auth/auth-service.js";
import { WorkerError, WorkerService } from "./modules/workers/worker-service.js";

const loginSchema = z.strictObject({
  workspaceId: z.string().min(1).max(128),
  email: z.email(),
  password: z.string().min(12).max(256),
});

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
  return "INTERNAL_ERROR";
};

export const createApp = (db: Database) => {
  const app = express();
  const auth = new AuthService(db);
  const workers = new WorkerService(db, auth);
  app.disable("x-powered-by");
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
      const principal = await auth.authenticateBearer(bearerToken(request.header("authorization")));
      if (principal.kind !== "user" || principal.role !== "admin") {
        throw new AuthError("FORBIDDEN", "Administrator access required");
      }
      const input = workerPairingRequestSchema.parse(request.body);
      const paired = await workers.pair(principal.workspaceId, input);
      response.set("Cache-Control", "no-store");
      response.status(201).json({ success: true, data: workerPairingResponseSchema.parse(paired) });
    } catch (error) {
      next(error);
    }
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
            : code === "INVALID_STATE" || code === "WORKER_UNAVAILABLE"
              ? 409
          : code === "INTERNAL_ERROR"
            ? 500
            : 401;
    const message =
      error instanceof AuthError || error instanceof WorkerError || error instanceof z.ZodError
        ? error.message
        : "An internal error occurred";
    const body: ApiResponse<never> = {
      success: false,
      error: { code, message, requestId: randomUUID() },
    };
    response.status(status).json(body);
  });

  return { app, auth, workers };
};
