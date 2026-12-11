import { initializeLogger } from "@livekit/agents";
import { afterEach, describe, expect, it, vi } from "vitest";

const fixture = vi.hoisted(() => ({ mode: "audio", starts: 0, stops: 0 }));
vi.mock("node:worker_threads", async () => {
  const { EventEmitter } = await import("node:events");
  return { Worker: class extends EventEmitter {
    constructor() { super(); fixture.starts += 1; }
    postMessage(request: { id: string }) {
      if (fixture.mode === "hang") return;
      queueMicrotask(() => {
        this.emit("message", fixture.mode === "error"
          ? { id: request.id, error: "Model unavailable" }
          : { id: request.id, sampleRate: 24_000, audio: new Float32Array([-2, -0.5, 0, 0.5, 2]) });
      });
    }
    terminate() { fixture.stops += 1; this.emit("exit", 0); return Promise.resolve(0); }
  } };
});

import { KokoroNodeTTS } from "../src/kokoro-node-tts.js";

initializeLogger({ pretty: false, level: "fatal" });
let provider: KokoroNodeTTS | undefined;
afterEach(async () => { await provider?.close(); provider = undefined; fixture.mode = "audio"; });
function createProvider() {
  provider = new KokoroNodeTTS({ KOKORO_VOICE: "af_heart", KOKORO_SPEED: 1, KOKORO_TIMEOUT_MS: 1_000 });
  provider.on("error", () => undefined);
  return provider;
}

describe("Node Kokoro worker adapter (fixture audio, not model inference)", () => {
  it("clips float audio to PCM, emits a final frame and reuses the synthesis worker", async () => {
    const tts = createProvider();
    const starts = fixture.starts;
    const frames = [];
    for await (const frame of tts.synthesize("Test speech")) frames.push(frame);
    expect(Array.from(frames.flatMap((event) => Array.from(event.frame.data))).slice(0, 5))
      .toEqual([-32767, -16383, 0, 16384, 32767]);
    expect(frames.at(-1)?.final).toBe(true);
    await tts.generate("Second request", new AbortController().signal);
    expect(fixture.starts - starts).toBe(1);
  });
  it("propagates model errors instead of returning silent audio", async () => {
    fixture.mode = "error";
    await expect(createProvider().generate("Test speech", new AbortController().signal)).rejects.toThrow("Model unavailable");
  });
  it("cancels pending synthesis and stops the worker when the provider closes", async () => {
    fixture.mode = "hang";
    const tts = createProvider();
    const result = tts.generate("Test speech", AbortSignal.timeout(20));
    await expect(result).rejects.toThrow();
    const stops = fixture.stops;
    await tts.close();
    expect(fixture.stops - stops).toBe(1);
    expect(() => tts.synthesize("Closed")).toThrow();
  });
  it("allows a user to interrupt speech and receive the next reply without a fatal TTS error", async () => {
    fixture.mode = "hang";
    const tts = createProvider();
    const errors = vi.fn();
    tts.on("error", errors);
    const controller = new AbortController();
    const stream = tts.synthesize("Interrupted greeting", undefined, controller.signal);
    const collect = (async () => {
      let frames = 0;
      for await (const event of stream) frames += event.frame.samplesPerChannel;
      return frames;
    })();
    await new Promise((resolve) => { setTimeout(resolve, 20); });
    controller.abort();
    expect(await collect).toBe(0);
    expect(stream.error).toBeUndefined();
    expect(errors).not.toHaveBeenCalled();
    fixture.mode = "audio";
    const alreadyCancelled = tts.synthesize("Already interrupted", undefined, controller.signal);
    let cancelledSamples = 0;
    for await (const event of alreadyCancelled) cancelledSamples += event.frame.samplesPerChannel;
    expect(cancelledSamples).toBe(0);
    expect(alreadyCancelled.error).toBeUndefined();
    let samples = 0;
    for await (const event of tts.synthesize("Next reply")) samples += event.frame.samplesPerChannel;
    expect(samples).toBeGreaterThan(0);
    expect(errors).not.toHaveBeenCalled();
  });
  it("still reports a synthesis deadline as an error when no interruption was requested", async () => {
    fixture.mode = "hang";
    provider = new KokoroNodeTTS({ KOKORO_VOICE: "af_heart", KOKORO_SPEED: 1, KOKORO_TIMEOUT_MS: 20 });
    const errors = vi.fn();
    provider.on("error", errors);
    const stream = provider.synthesize("Timed out speech");
    let samples = 0;
    for await (const event of stream) samples += event.frame.samplesPerChannel;
    expect(samples).toBe(0);
    expect(stream.error?.name).toBe("TimeoutError");
    expect(errors).toHaveBeenCalledOnce();
  });
});
