import { z } from "zod";

const environmentSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().max(65_535).default(3_001),
  DATABASE_URL: z.string().startsWith("file:").default("file:./data/metamate.db"),
  PUBLIC_APP_URL: z.url(),
  ALLOWED_ORIGINS: z.string().min(1),
  AUTH_SECRET: z.string().min(32),
  WORKER_PAIRING_SECRET: z.string().min(32),
  AGENT_SERVICE_SECRET: z.string().min(32),
});

export interface ApiConfig {
  nodeEnv: "development" | "test" | "production";
  port: number;
  databasePath: string;
  publicAppUrl: string;
  allowedOrigins: string[];
}

export const loadApiConfig = (environment: NodeJS.ProcessEnv): ApiConfig => {
  const parsed = environmentSchema.parse(environment);
  return {
    nodeEnv: parsed.NODE_ENV,
    port: parsed.PORT,
    databasePath: parsed.DATABASE_URL.slice("file:".length),
    publicAppUrl: parsed.PUBLIC_APP_URL,
    allowedOrigins: parsed.ALLOWED_ORIGINS.split(",").map((origin) => origin.trim()),
  };
};
