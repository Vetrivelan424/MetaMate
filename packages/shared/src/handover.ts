import { z } from "zod";

import { expertiseSchema } from "./calendar.js";

export const escalationRequestSchema = z.strictObject({
  slug: z.string().min(1).max(128),
  consent: z.literal(true),
  expertise: expertiseSchema,
  question: z.string().trim().min(1).max(1_000),
});

export const invitationResponseSchema = z.strictObject({
  decision: z.enum(["accept", "decline"]),
});

export type EscalationRequest = z.infer<typeof escalationRequestSchema>;
