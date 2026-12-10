import { z } from "zod";

const agentConfigSchema = z.object({
  LIVEKIT_URL: z.url().refine((value) => value.startsWith("wss://") || value.startsWith("ws://")),
  LIVEKIT_API_KEY: z.string().min(1),
  LIVEKIT_API_SECRET: z.string().min(1),
  LIVEKIT_AGENT_NAME: z.string().min(1),
  AI_PROVIDER: z.literal("OPEN_AI"),
  AI_API_KEY: z.string().min(1),
  AI_VOICE_MODEL: z.string().min(1).default("gpt-realtime-2.1"),
});

export function loadAgentConfig(env: NodeJS.ProcessEnv = process.env) {
  const result = agentConfigSchema.safeParse(env);
  if (!result.success) {
    throw new Error(`Agent configuration missing or invalid: ${result.error.issues.map((issue) => issue.path.join(".")).join(", ")}`);
  }
  return result.data;
}
