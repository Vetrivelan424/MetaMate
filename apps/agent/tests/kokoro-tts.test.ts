import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

import { initializeLogger } from "@livekit/agents";
import { afterEach, describe, expect, it } from "vitest";

import { loadAgentConfig } from "../src/config.js";
import { KokoroTTS } from "../src/kokoro-tts.js";

initializeLogger({ pretty: false, level: "fatal" });
const cleanup: (() => Promise<void>)[] = [];
afterEach(async () => { for (const close of cleanup.splice(0).reverse()) await close(); });

async function provider(handler: (request: IncomingMessage, response: ServerResponse) => void) {
  const server = createServer(handler);
  await new Promise<void>((resolve) => { server.listen(0, "127.0.0.1", resolve); });
  cleanup.push(() => new Promise<void>((resolve, reject) => {
    server.closeAllConnections();
    server.close((error) => { if (error) reject(error); else resolve(); });
  }));
  const baseURL = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}/v1`;
  const tts = new KokoroTTS({ KOKORO_BASE_URL: baseURL, KOKORO_VOICE: "af_heart",
    KOKORO_SPEED: 1, KOKORO_TIMEOUT_MS: 1_000 });
  tts.on("error", () => undefined);
  cleanup.push(() => tts.close());
  return { tts, baseURL };
}

describe("Kokoro transport (HTTP fixtures, not model inference)", () => {
  it("sends only a local speech request and preserves PCM samples split across HTTP chunks", async () => {
    let requestPath: string | undefined;
    let requestBody = "";
    const pcm = Buffer.alloc(4_800);
    for (let i = 0; i < pcm.length / 2; i++) pcm.writeInt16LE(i - 1_200, i * 2);
    const { tts } = await provider((request, response) => {
      requestPath = request.url;
      request.setEncoding("utf8");
      request.on("data", (chunk: string) => { requestBody += chunk; });
      request.on("end", () => {
        response.writeHead(200, { "content-type": "audio/pcm" });
        response.write(pcm.subarray(0, 13));
        setTimeout(() => { response.end(pcm.subarray(13)); }, 5);
      });
    });
    const stream = tts.synthesize("Hello from MetaMate.");
    const samples: number[] = [];
    const finals: boolean[] = [];
    for await (const event of stream) {
      expect(event.frame.sampleRate).toBe(24_000);
      expect(event.frame.channels).toBe(1);
      samples.push(...event.frame.data);
      finals.push(event.final);
    }
    expect(stream.error).toBeUndefined();
    expect(requestPath).toBe("/v1/audio/speech");
    expect(JSON.parse(requestBody) as unknown).toEqual({ model: "kokoro", input: "Hello from MetaMate.",
      voice: "af_heart", speed: 1, response_format: "pcm", stream: true });
    expect(samples).toEqual(Array.from({ length: 2_400 }, (_, i) => i - 1_200));
    expect(finals.filter(Boolean)).toHaveLength(1);
    expect(finals.at(-1)).toBe(true);
  });

  it.each([
    [503, "application/json", Buffer.from('{"detail":"private server diagnostic"}')],
    [200, "audio/wav", Buffer.alloc(100)],
    [200, "audio/pcm", Buffer.alloc(0)],
    [200, "audio/pcm", Buffer.alloc(1)],
  ])("rejects invalid speech responses: HTTP %s / %s / %s", async (status, type, body) => {
    const { tts } = await provider((_request, response) => {
      response.writeHead(status, { "content-type": type }); response.end(body);
    });
    const stream = tts.synthesize("Hello.");
    const frames = [];
    for await (const event of stream) frames.push(event);
    expect(frames).toHaveLength(0);
    expect(stream.error).toBeInstanceOf(Error);
    expect(stream.error?.message).not.toContain("private server diagnostic");
  });

  it("times out an unavailable response without falling back to a cloud voice", async () => {
    const { tts } = await provider(() => undefined);
    const stream = tts.synthesize("Hello.");
    for await (const event of stream) expect.fail(`Unexpected frame: ${event.requestId}`);
    expect(stream.error).toBeInstanceOf(Error);
  });

  it("stops an in-flight speech request on interruption and refuses already cancelled requests", async () => {
    let requestStarted!: () => void;
    const started = new Promise<void>((resolve) => { requestStarted = resolve; });
    const { tts } = await provider(() => { requestStarted(); });
    const controller = new AbortController();
    const stream = tts.synthesize("Hello.", undefined, controller.signal);
    await started;
    controller.abort();
    for await (const event of stream) expect.fail(`Unexpected frame: ${event.requestId}`);
    expect(() => tts.synthesize("Hello.", undefined, controller.signal)).toThrow();
    await tts.close();
    expect(() => tts.synthesize("Hello.")).toThrow();
  });
});

describe("voice configuration", () => {
  const env = { LIVEKIT_URL: "wss://example.test", LIVEKIT_API_KEY: "test", LIVEKIT_API_SECRET: "test",
    LIVEKIT_AGENT_NAME: "metamate-agent", AI_PROVIDER: "GOOGLE_GEMINI", GOOGLE_API_KEY: "test-only" };

  it("defaults to Gemini text/transcription and local Kokoro", () => {
    const config = loadAgentConfig(env);
    expect(config.AI_MODEL).toBe("gemini-3.1-flash-lite");
    expect(config.GEMINI_STT_MODEL).toBe("gemini-transcribe-1");
    expect(config.TTS_PROVIDER).toBe("KOKORO");
    expect(config.KOKORO_BASE_URL).toBe("http://127.0.0.1:8880/v1");
  });

  it.each(["https://voice.example/v1", "http://example.test/v1", "http://user:pass@localhost/v1",
    "http://127.0.0.1/v1?token=secret", "http://localhost/other"])('rejects nonlocal or credentialed TTS URL %s', (url) => {
    expect(() => loadAgentConfig({ ...env, KOKORO_BASE_URL: url })).toThrow(/KOKORO_BASE_URL/);
  });

  it("rejects a native-audio Live model in the text conversation pipeline", () => {
    expect(() => loadAgentConfig({ ...env, AI_MODEL: "gemini-3.1-flash-live-preview" })).toThrow(/AI_MODEL/);
  });
});
