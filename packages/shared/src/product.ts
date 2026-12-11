import { z } from "zod";

import { authorizedOriginSchema, identifierSchema, utcTimestampSchema } from "./common.js";

export const productRegistrationSchema = z.strictObject({
  name: z.string().trim().min(1).max(128),
  authorizedOrigin: authorizedOriginSchema,
});

export const registeredProductSchema = productRegistrationSchema.extend({
  id: identifierSchema,
  workspaceId: identifierSchema,
});

export const demoLinkCreateSchema = z.strictObject({
  productId: identifierSchema,
});

export const productReadinessSchema = z.strictObject({
  productId: identifierSchema,
  hasPairedWorker: z.boolean(),
  workerOnline: z.boolean(),
  workerReady: z.boolean(),
  agentReady: z.boolean(),
  captureReady: z.boolean(),
  canStart: z.boolean(),
  reasons: z.array(z.string()),
});

export const demoLinkResponseSchema = z.strictObject({
  id: identifierSchema,
  productId: identifierSchema,
  slug: z.string().min(1),
  expiresAt: utcTimestampSchema,
});

export const demoLinkMetadataSchema = z.strictObject({
  productId: identifierSchema,
  productName: z.string().min(1),
  authorizedOrigin: authorizedOriginSchema,
  expiresAt: utcTimestampSchema,
  readiness: productReadinessSchema,
});

export type ProductRegistration = z.infer<typeof productRegistrationSchema>;
export type DemoLinkCreate = z.infer<typeof demoLinkCreateSchema>;
export type ProductReadiness = z.infer<typeof productReadinessSchema>;
