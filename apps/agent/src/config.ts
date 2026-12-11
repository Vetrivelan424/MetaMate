import { z } from "zod";

const agentConfigSchema = z.object({
  LIVEKIT_URL: z.url().refine((value) => value.startsWith("wss://") || value.startsWith("ws://")),
  LIVEKIT_API_KEY: z.string().min(1),
  LIVEKIT_API_SECRET: z.string().min(1),
  LIVEKIT_AGENT_NAME: z.string().min(1),
  AI_PROVIDER: z.literal("GOOGLE_GEMINI"),
  GOOGLE_API_KEY: z.string().min(1),
  AI_MODEL: z.string().min(1).default("gemini-3.1-flash-live-preview"),
  METAMATE_API_URL: z.url().refine((value) => {
    const url = new URL(value);
    return url.origin === value && (url.protocol === "https:" ||
      (url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname)));
  }),
});

export function loadAgentConfig(env: NodeJS.ProcessEnv = process.env) {
  const result = agentConfigSchema.safeParse({
    ...env, METAMATE_API_URL: env.METAMATE_API_URL ?? `http://127.0.0.1:${env.PORT ?? "3001"}`,
  });
  if (!result.success) {
    throw new Error(`Agent configuration missing or invalid: ${result.error.issues.map((issue) => issue.path.join(".")).join(", ")}`);
  }
  return result.data;
}
