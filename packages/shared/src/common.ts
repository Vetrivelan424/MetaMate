import { z } from "zod";

export const identifierSchema = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[A-Za-z0-9][A-Za-z0-9._:-]*$/);

export const utcTimestampSchema = z.iso.datetime({ offset: false });
export const absoluteUrlSchema = z.url().max(2_048);
export const authorizedOriginSchema = z
  .url()
  .max(512)
  .refine((value) => new URL(value).origin === value, {
    message: "Expected an origin without a path, query, or fragment",
  })
  .refine((value) => {
    const url = new URL(value);
    return url.protocol === "https:" || (url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname));
  }, {
    message: "Expected HTTPS or a local HTTP origin",
  });

export const participantRoleSchema = z.enum([
  "admin",
  "employee",
  "prospect",
  "worker",
  "agent",
]);

export const controlOwnerSchema = z.enum(["ai", "human", "paused"]);
export const mediaStateSchema = z.enum([
  "disconnected",
  "connecting",
  "ready",
  "interrupted",
]);

export type ParticipantRole = z.infer<typeof participantRoleSchema>;
export type ControlOwner = z.infer<typeof controlOwnerSchema>;
export type MediaState = z.infer<typeof mediaStateSchema>;
