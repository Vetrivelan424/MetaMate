import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  LOGIFLOW_PORT: z.coerce.number().int().positive().max(65_535).default(5_174),
  LOGIFLOW_DATABASE_URL: z.string().startsWith("file:").default("file:./data/logiflow.db"),
  LOGIFLOW_DEMO_EMAIL: z.email(),
  LOGIFLOW_DEMO_PASSWORD: z.string().min(12),
});

export const loadConfig = (environment: NodeJS.ProcessEnv) => {
  const value = schema.parse(environment);
  return {
    port: value.LOGIFLOW_PORT,
    databasePath: value.LOGIFLOW_DATABASE_URL.slice("file:".length),
    email: value.LOGIFLOW_DEMO_EMAIL,
    password: value.LOGIFLOW_DEMO_PASSWORD,
    secureCookies: value.NODE_ENV === "production",
  };
};
