import { z } from "zod";

const agentConfigSchema = z.object({
  LIVEKIT_URL: z.url().refine((value) => value.startsWith("wss://") || value.startsWith("ws://")),
  LIVEKIT_API_KEY: z.string().min(1),
  LIVEKIT_API_SECRET: z.string().min(1),
  LIVEKIT_AGENT_NAME: z.string().min(1),
  AI_PROVIDER: z.literal("GOOGLE_GEMINI"),
  GOOGLE_API_KEY: z.string().min(1),
  AI_MODEL: z.string().min(1).refine((value) => !/live|native-audio/i.test(value), {
    message: "Use a Gemini text model for the Kokoro pipeline, for example gemini-3.1-flash-lite",
  }).default("gemini-3.1-flash-lite"),
  GEMINI_STT_MODEL: z.literal("gemini-transcribe-1").default("gemini-transcribe-1"),
  TTS_PROVIDER: z.literal("KOKORO").default("KOKORO"),
  KOKORO_BASE_URL: z.url().refine((value) => {
    const url = new URL(value);
    return url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) &&
      url.pathname === "/v1" && !url.search && !url.hash && !url.username && !url.password;
  }, { message: "Use a local Kokoro endpoint such as http://127.0.0.1:8880/v1" })
    .default("http://127.0.0.1:8880/v1"),
  KOKORO_VOICE: z.string().regex(/^[a-z]{2}_[a-z0-9_]+$/).default("af_heart"),
  KOKORO_SPEED: z.coerce.number().min(0.5).max(2).default(1),
  KOKORO_TIMEOUT_MS: z.coerce.number().int().min(1_000).max(120_000).default(60_000),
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
