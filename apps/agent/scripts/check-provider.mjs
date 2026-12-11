import { initializeLogger, llm } from "@livekit/agents";
import * as google from "@livekit/agents-plugin-google";

import { loadAgentConfig } from "../src/config.ts";
import { KokoroTTS } from "../src/kokoro-tts.ts";

initializeLogger({ pretty: false, level: "fatal" });
try {
  const config = loadAgentConfig();
  const checks = [config.AI_MODEL, config.GEMINI_STT_MODEL].map(async (model) => {
    try {
      const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}`, {
        headers: { "x-goog-api-key": config.GOOGLE_API_KEY }, signal: AbortSignal.timeout(15_000),
      });
      console.log(`Gemini model ${model} metadata status: ${response.status}`);
      if (!response.ok) process.exitCode = 1;
    } catch {
      console.error(`Gemini model ${model} metadata check failed (network).`);
      process.exitCode = 1;
    }
  });
  checks.push((async () => {
    const model = new google.LLM({ model: config.AI_MODEL, apiKey: config.GOOGLE_API_KEY,
      httpOptions: { timeout: 15_000 } });
    let failed = false;
    model.on("error", () => { failed = true; });
    const chatCtx = llm.ChatContext.empty();
    chatCtx.addMessage({ role: "user", content: "Request the voice_provider_probe tool to check the connection." });
    const stream = model.chat({ chatCtx, toolChoice: "required",
      connOptions: { maxRetry: 0, timeoutMs: 15_000, retryIntervalMs: 0 },
      toolCtx: [llm.tool({ name: "voice_provider_probe", description: "Check the voice model connection; no browser action.",
        execute: () => "This probe does not execute tools." })],
    });
    try {
      const reply = await stream.collect();
      if (failed || !reply.toolCalls.some((call) => call.name === "voice_provider_probe")) throw new Error("No tool request");
      console.log("Gemini text model returned a real tool-call request (probe only; no browser action).");
    } catch {
      console.error("Gemini text/tool inference failed. Model metadata alone does not prove inference availability; check streaming network access, model access and quota.");
      process.exitCode = 1;
    } finally { stream.close(); }
  })());
  checks.push((async () => {
    const tts = new KokoroTTS(config);
    // Never log the response body or generated speech text.
    tts.on("error", () => undefined);
    try {
      const stream = tts.synthesize("MetaMate voice check.");
      let samples = 0;
      for await (const event of stream) samples += event.frame.samplesPerChannel;
      if (stream.error || !samples) throw new Error("No valid PCM");
      console.log(`Local Kokoro synthesized ${samples} samples at 24000 Hz (mono PCM).`);
    } catch {
      console.error("Local Kokoro synthesis failed. Start Docker Desktop, then docker compose -f apps/agent/compose.kokoro.yaml up -d. Check the configured local URL and voice.");
      process.exitCode = 1;
    } finally { await tts.close(); }
  })());
  await Promise.all(checks);
  console.log("Provider checks do not prove a LiveKit conversation or a spoken browser action. Gemini recognition/conversation and LiveKit usage may still incur charges.");
} catch (error) {
  console.error(error instanceof Error ? error.message : "Invalid provider configuration.");
  process.exitCode = 1;
}
