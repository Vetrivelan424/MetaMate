import { z } from "zod";

import { browserCommandSchema, browserResultSchema, pageSnapshotSchema } from "./browser.js";
import {
  controlOwnerSchema,
  identifierSchema,
  mediaStateSchema,
  utcTimestampSchema,
} from "./common.js";
import {
  demoSessionStateSchema,
  invitationStateSchema,
  workerStateSchema,
} from "./lifecycle.js";

const eventEnvelopeShape = {
  eventId: identifierSchema,
  timestamp: utcTimestampSchema,
  workspaceId: identifierSchema,
};

const sessionEventEnvelopeShape = {
  ...eventEnvelopeShape,
  sessionId: identifierSchema,
};

export const workerToApiEventSchema = z.discriminatedUnion("type", [
  z.strictObject({
    ...eventEnvelopeShape,
    type: z.literal("worker:register"),
    payload: z.strictObject({
      workerId: identifierSchema,
      productId: identifierSchema,
      state: workerStateSchema,
    }),
  }),
  z.strictObject({
    ...eventEnvelopeShape,
    type: z.literal("worker:heartbeat"),
    payload: z.strictObject({
      workerId: identifierSchema,
      state: workerStateSchema,
      leaseId: identifierSchema.optional(),
    }),
  }),
  z.strictObject({
    ...eventEnvelopeShape,
    type: z.literal("worker:status"),
    payload: z.strictObject({
      workerId: identifierSchema,
      state: workerStateSchema,
      reason: z.string().max(1_000).optional(),
    }),
  }),
  z.strictObject({
    ...sessionEventEnvelopeShape,
    type: z.literal("product:snapshot"),
    payload: pageSnapshotSchema,
  }),
  z.strictObject({
    ...sessionEventEnvelopeShape,
    type: z.literal("product:capability-discovered"),
    payload: z.strictObject({
      capabilityId: identifierSchema,
      name: z.string().min(1).max(256),
      evidence: z.string().min(1).max(2_000),
      confidence: z.number().min(0).max(1),
    }),
  }),
  z.strictObject({
    ...sessionEventEnvelopeShape,
    type: z.literal("browser:result"),
    payload: browserResultSchema,
  }),
  z.strictObject({
    ...sessionEventEnvelopeShape,
    type: z.literal("media:status"),
    payload: z.strictObject({
      state: mediaStateSchema,
      reason: z.string().max(1_000).optional(),
    }),
  }),
]);

export const apiToWorkerEventSchema = z.discriminatedUnion("type", [
  z.strictObject({
    ...sessionEventEnvelopeShape,
    type: z.literal("product:observe"),
    payload: z.strictObject({ workerId: identifierSchema }),
  }),
  z.strictObject({
    ...sessionEventEnvelopeShape,
    type: z.literal("session:assigned"),
    payload: z.strictObject({
      workerId: identifierSchema,
      productId: identifierSchema,
      roomName: identifierSchema,
    }),
  }),
  z.strictObject({
    ...eventEnvelopeShape,
    type: z.literal("product:discover"),
    payload: z.strictObject({
      productId: identifierSchema,
      maxSteps: z.number().int().positive().max(500),
    }),
  }),
  z.strictObject({
    ...sessionEventEnvelopeShape,
    type: z.literal("browser:execute"),
    payload: browserCommandSchema,
  }),
  z.strictObject({
    ...sessionEventEnvelopeShape,
    type: z.literal("browser:cancel"),
    payload: z.strictObject({
      commandId: identifierSchema,
      reason: z.string().min(1).max(1_000),
    }),
  }),
  z.strictObject({
    ...eventEnvelopeShape,
    type: z.literal("worker:reset"),
    payload: z.strictObject({
      workerId: identifierSchema,
      reason: z.string().min(1).max(1_000),
    }),
  }),
  z.strictObject({
    ...sessionEventEnvelopeShape,
    type: z.literal("session:stop"),
    payload: z.strictObject({
      reason: z.string().min(1).max(1_000),
    }),
  }),
]);

const clientEventTypeSchema = z.enum([
  "session:update",
  "conversation:message",
  "discovery:progress",
  "browser:action-status",
  "expert:invite",
  "expert:invitation-status",
  "expert:joined",
  "expert:left",
  "control:changed",
  "calendar:booking-created",
  "analytics:ready",
]);

export const apiToClientEventSchema = z.strictObject({
  ...sessionEventEnvelopeShape,
  type: clientEventTypeSchema,
  payload: z.strictObject({
    state: z
      .union([
        demoSessionStateSchema,
        invitationStateSchema,
        controlOwnerSchema,
        z.string().min(1).max(128),
      ])
      .optional(),
    entityId: identifierSchema.optional(),
    message: z.string().max(2_000).optional(),
    progress: z.number().min(0).max(1).optional(),
  }),
});

export type WorkerToApiEvent = z.infer<typeof workerToApiEventSchema>;
export type ApiToWorkerEvent = z.infer<typeof apiToWorkerEventSchema>;
export type ApiToClientEvent = z.infer<typeof apiToClientEventSchema>;
