import { z } from "zod";

import { expertiseSchema } from "./calendar.js";
import { identifierSchema, utcTimestampSchema } from "./common.js";
import { invitationStateSchema } from "./lifecycle.js";

export const escalationRequestSchema = z.strictObject({
  slug: z.string().min(1).max(128),
  consent: z.literal(true),
  expertise: expertiseSchema,
  question: z.string().trim().min(1).max(1_000),
});

export const invitationResponseSchema = z.strictObject({
  decision: z.enum(["accept", "decline"]),
});

export const expertInvitationSchema = z.strictObject({
  id: identifierSchema,
  sessionId: identifierSchema,
  question: z.string().max(1_000),
  expertise: expertiseSchema,
  state: invitationStateSchema,
  expiresAt: utcTimestampSchema,
});

export const expertInvitationListSchema = z.array(expertInvitationSchema);

export const expertInvitationDecisionSchema = z.strictObject({
  id: identifierSchema,
  state: z.enum(["accepted", "declined"]),
  roomName: identifierSchema.optional(),
  token: z.string().min(20).optional(),
});

export const expertJoinVerificationSchema = z.strictObject({
  id: identifierSchema,
  joined: z.boolean(),
  state: z.enum(["accepted", "joined"]),
});

export const guestInvitationSchema = z.strictObject({
  id: identifierSchema,
  expertName: z.string().min(1),
  state: invitationStateSchema,
  expiresAt: utcTimestampSchema,
  joinedAt: utcTimestampSchema.nullable(),
});

export const guestInvitationListSchema = z.array(guestInvitationSchema);

export const escalationResponseSchema = z.strictObject({
  id: identifierSchema,
  sessionId: identifierSchema,
  employeeId: identifierSchema,
  expertName: z.string().min(1),
  state: z.literal("invited"),
  expiresAt: utcTimestampSchema,
});

export type EscalationRequest = z.infer<typeof escalationRequestSchema>;
