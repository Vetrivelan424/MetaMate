import { z } from "zod";

import {
  absoluteUrlSchema,
  identifierSchema,
  utcTimestampSchema,
} from "./common.js";

export const browserActionSchema = z.enum([
  "observe",
  "click",
  "scroll",
  "select",
  "type",
  "navigate",
]);

export const discoveredElementSchema = z.strictObject({
  id: identifierSchema,
  role: z.string().min(1).max(64),
  label: z.string().max(512),
  type: z.string().max(64).optional(),
  allowedActions: z.array(browserActionSchema).max(6),
  safeOptions: z.array(z.string().max(256)).max(100).optional(),
  disabled: z.boolean(),
  locatorFingerprint: z.string().min(1).max(512),
});

export const pageSnapshotSchema = z.strictObject({
  snapshotId: identifierSchema,
  sessionId: identifierSchema,
  productId: identifierSchema,
  workerId: identifierSchema,
  pageUrl: absoluteUrlSchema,
  title: z.string().max(512),
  sanitizedVisibleText: z.string().max(20_000),
  discoveredElements: z.array(discoveredElementSchema).max(1_000),
  timestamp: utcTimestampSchema,
});

const commandEnvelopeShape = {
  sessionId: identifierSchema,
  workerId: identifierSchema,
  commandId: identifierSchema,
  snapshotId: identifierSchema,
  timeoutMs: z.number().int().min(100).max(30_000),
  expectedOutcome: z.string().min(1).max(1_000).optional(),
};

export const browserCommandSchema = z.discriminatedUnion("action", [
  z.strictObject({
    ...commandEnvelopeShape,
    action: z.literal("observe"),
  }),
  z.strictObject({
    ...commandEnvelopeShape,
    action: z.literal("click"),
    elementId: identifierSchema,
  }),
  z.strictObject({
    ...commandEnvelopeShape,
    action: z.literal("scroll"),
    elementId: identifierSchema.optional(),
    direction: z.enum(["up", "down"]),
    distancePx: z.number().int().positive().max(5_000),
  }),
  z.strictObject({
    ...commandEnvelopeShape,
    action: z.literal("select"),
    elementId: identifierSchema,
    value: z.string().max(512),
  }),
  z.strictObject({
    ...commandEnvelopeShape,
    action: z.literal("type"),
    elementId: identifierSchema,
    value: z.string().max(2_000),
  }),
  z.strictObject({
    ...commandEnvelopeShape,
    action: z.literal("navigate"),
    url: absoluteUrlSchema,
  }),
]);

const agentActionShape = {
  snapshotId: identifierSchema,
  expectedOutcome: z.string().min(1).max(1_000).optional(),
};

export const agentBrowserActionSchema = z.discriminatedUnion("action", [
  z.strictObject({ ...agentActionShape, action: z.literal("click"), elementId: identifierSchema }),
  z.strictObject({ ...agentActionShape, action: z.literal("select"), elementId: identifierSchema,
    value: z.string().max(512) }),
  z.strictObject({ ...agentActionShape, action: z.literal("scroll"), elementId: identifierSchema.optional(),
    direction: z.enum(["up", "down"]), distancePx: z.number().int().positive().max(5_000) }),
  z.strictObject({ ...agentActionShape, action: z.literal("navigate"), url: absoluteUrlSchema }),
]);

export const browserErrorCodeSchema = z.enum([
  "CANCELLED",
  "COMMAND_REPLAY",
  "CROSS_SESSION",
  "ELEMENT_NOT_FOUND",
  "FORBIDDEN_ACTION",
  "NAVIGATION_BLOCKED",
  "STALE_SNAPSHOT",
  "TIMEOUT",
  "UNAUTHORIZED_ORIGIN",
  "VERIFICATION_FAILED",
  "WORKER_DISCONNECTED",
]);

export const browserEvidenceSchema = z.strictObject({
  summary: z.string().max(2_000),
  visibleText: z.array(z.string().max(1_000)).max(20),
  elementIds: z.array(identifierSchema).max(100),
});

export const browserResultSchema = z.strictObject({
  sessionId: identifierSchema,
  workerId: identifierSchema,
  commandId: identifierSchema,
  success: z.boolean(),
  verified: z.boolean(),
  currentUrl: absoluteUrlSchema,
  newSnapshotId: identifierSchema.optional(),
  evidence: browserEvidenceSchema,
  errorCode: browserErrorCodeSchema.optional(),
  durationMs: z.number().int().nonnegative().max(120_000),
});

export type BrowserAction = z.infer<typeof browserActionSchema>;
export type DiscoveredElement = z.infer<typeof discoveredElementSchema>;
export type PageSnapshot = z.infer<typeof pageSnapshotSchema>;
export type BrowserCommand = z.infer<typeof browserCommandSchema>;
export type BrowserErrorCode = z.infer<typeof browserErrorCodeSchema>;
export type BrowserResult = z.infer<typeof browserResultSchema>;
export type AgentBrowserAction = z.infer<typeof agentBrowserActionSchema>;
