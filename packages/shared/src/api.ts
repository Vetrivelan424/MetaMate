import { z } from "zod";

import { authorizedOriginSchema, identifierSchema, utcTimestampSchema } from "./common.js";

export const workerPairingRequestSchema = z.strictObject({
  productId: identifierSchema,
  authorizedOrigin: authorizedOriginSchema,
});

export const workerPairingResponseSchema = z.strictObject({
  workerId: identifierSchema,
  workspaceId: identifierSchema,
  productId: identifierSchema,
  authorizedOrigin: authorizedOriginSchema,
  token: z.string().min(1),
  expiresAt: utcTimestampSchema,
});

export type WorkerPairingRequest = z.infer<typeof workerPairingRequestSchema>;
export type WorkerPairingResponse = z.infer<typeof workerPairingResponseSchema>;

export const userLoginResponseSchema = z.strictObject({
  token: z.string().min(20),
  expiresAt: utcTimestampSchema,
  principal: z.strictObject({
    kind: z.literal("user"),
    userId: identifierSchema,
    workspaceId: identifierSchema,
    role: z.enum(["admin", "employee"]),
    sessionId: identifierSchema,
  }),
});

export const sessionStartResponseSchema = z.strictObject({
  sessionId: identifierSchema,
  roomName: z.string().min(1),
  state: z.literal("preparing"),
  workerId: identifierSchema,
  dispatchId: z.string().min(1),
  token: z.string().min(20),
});

export const apiErrorCodeSchema = z.enum([
  "AUTHENTICATION_REQUIRED",
  "CALENDAR_CONFLICT",
  "FORBIDDEN",
  "INTERNAL_ERROR",
  "INVALID_STATE",
  "NOT_FOUND",
  "RATE_LIMITED",
  "RESOURCE_CONFLICT",
  "VALIDATION_ERROR",
  "WORKER_UNAVAILABLE",
]);

export const apiErrorDetailSchema = z.strictObject({
  code: apiErrorCodeSchema,
  message: z.string().min(1).max(1_000),
  requestId: identifierSchema,
});

export const apiSuccessSchema = <TSchema extends z.ZodType>(schema: TSchema) =>
  z.strictObject({
    success: z.literal(true),
    data: schema,
  });

export const apiErrorResponseSchema = z.strictObject({
  success: z.literal(false),
  error: apiErrorDetailSchema,
});

export const apiResponseSchema = <TSchema extends z.ZodType>(schema: TSchema) =>
  z.discriminatedUnion("success", [apiSuccessSchema(schema), apiErrorResponseSchema]);

export type ApiErrorCode = z.infer<typeof apiErrorCodeSchema>;
export type ApiErrorDetail = z.infer<typeof apiErrorDetailSchema>;
export interface ApiSuccess<TData> {
  success: true;
  data: TData;
}
export type ApiFailure = z.infer<typeof apiErrorResponseSchema>;
export type ApiResponse<TData> = ApiSuccess<TData> | ApiFailure;
