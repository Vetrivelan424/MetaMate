import { z } from "zod";

import { utcTimestampSchema } from "./common.js";

export const expertiseSchema = z.enum([
  "sales", "business_analysis", "technical", "product", "account", "operations",
]);

export const employeePresenceSchema = z.enum(["offline", "available", "busy"]);

export const availabilityWindowSchema = z.strictObject({
  startUtc: utcTimestampSchema,
  endUtc: utcTimestampSchema,
}).refine((window) => window.endUtc > window.startUtc, "End must be after start");

export const setAvailabilitySchema = z.strictObject({
  windows: z.array(availabilityWindowSchema).max(60),
});

export const expertSearchSchema = z.strictObject({
  expertise: expertiseSchema,
  startUtc: utcTimestampSchema,
  endUtc: utcTimestampSchema,
}).refine((query) => query.endUtc > query.startUtc, "End must be after start");

export const presenceUpdateSchema = z.strictObject({ presence: employeePresenceSchema });

export type Expertise = z.infer<typeof expertiseSchema>;
export type ExpertSearch = z.infer<typeof expertSearchSchema>;
export type AvailabilityWindow = z.infer<typeof availabilityWindowSchema>;
