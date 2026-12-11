import { randomUUID } from "node:crypto";
import { Worker } from "node:worker_threads";
import { AudioByteStream, tts, type APIConnectOptions } from "@livekit/agents";
import type { loadAgentConfig } from "./config.js";

type Options = Pick<ReturnType<typeof loadAgentConfig>, "KOKORO_VOICE" | "KOKORO_SPEED" | "KOKORO_TIMEOUT_MS">;
interface SynthesisResult { id: string; audio?: Float32Array; sampleRate?: number; error?: string }

export class KokoroNodeTTS extends tts.TTS {
  label = "kokoro-node.TTS";
  private readonly lifetime = new AbortController();
  private worker: Worker | undefined;
  constructor(readonly options: Options) { super(24_000, 1, { streaming: false }); }
  override get model() { return "Kokoro-82M-v1.0-ONNX"; }
  override get provider() { return "local-kokoro-js"; }
  synthesize(text: string, connOptions?: APIConnectOptions, abortSignal?: AbortSignal) {
    this.lifetime.signal.throwIfAborted();
    const signal = AbortSignal.any([this.lifetime.signal, ...(abortSignal ? [abortSignal] : [])]);
    return new KokoroNodeStream(text, this, connOptions, signal);
  }
  stream(): tts.SynthesizeStream { throw new Error("Use LiveKit's TTS stream adapter for Kokoro"); }
  async generate(text: string, signal: AbortSignal): Promise<Float32Array> {
    signal.throwIfAborted();
    if (!this.worker) {
      const nextWorker = new Worker(new URL("../scripts/kokoro-worker.mjs", import.meta.url), { execArgv: [] });
      // A request may have been cancelled before a background initialization error arrives.
      const clearWorker = () => { if (this.worker === nextWorker) this.worker = undefined; };
      nextWorker.on("error", clearWorker);
      nextWorker.on("exit", clearWorker);
      this.worker = nextWorker;
    }
    const worker = this.worker;
    const id = randomUUID();
    return new Promise((resolve, reject) => {
      const cleanup = () => {
        worker.off("message", onMessage); worker.off("error", onError); worker.off("exit", onExit);
        signal.removeEventListener("abort", onAbort);
      };
      const onError = (error: Error) => { cleanup(); this.worker = undefined; reject(error); };
      const onExit = () => { onError(new Error("Kokoro synthesis worker stopped")); };
      const onAbort = () => { cleanup(); reject(signal.reason instanceof Error ? signal.reason : new Error("Synthesis cancelled")); };
      const onMessage = (result: SynthesisResult) => {
        if (result.id !== id) return;
        cleanup();
        if (result.error || result.sampleRate !== 24_000 || !result.audio?.length) {
          reject(new Error(result.error ?? "Kokoro returned invalid audio"));
        } else resolve(result.audio);
      };
      worker.on("message", onMessage); worker.once("error", onError); worker.once("exit", onExit);
      signal.addEventListener("abort", onAbort, { once: true });
      worker.postMessage({ id, text, voice: this.options.KOKORO_VOICE, speed: this.options.KOKORO_SPEED });
    });
  }
  override async close(): Promise<void> {
    this.lifetime.abort();
    const worker = this.worker;
    this.worker = undefined;
    await worker?.terminate();
  }
}

class KokoroNodeStream extends tts.ChunkedStream {
  label = "kokoro-node.ChunkedStream";
  constructor(text: string, private readonly kokoro: KokoroNodeTTS, options?: APIConnectOptions, signal?: AbortSignal) {
    super(text, kokoro, options, signal);
    if (signal?.aborted) this.abortController.abort();
  }
  protected async run() {
    const signal = AbortSignal.any([this.abortSignal, AbortSignal.timeout(this.kokoro.options.KOKORO_TIMEOUT_MS)]);
    try {
      const audio = await this.kokoro.generate(this.inputText, signal);
      signal.throwIfAborted();
      const pcm = new ArrayBuffer(audio.length * 2);
      const view = new DataView(pcm);
      audio.forEach((sample, i) => {
        view.setInt16(i * 2, Math.round(Math.max(-1, Math.min(1, sample)) * 32767), true);
      });
      const bytes = new AudioByteStream(24_000, 1);
      const frames = [...bytes.write(pcm), ...bytes.flush()];
      const requestId = randomUUID();
      for (const [index, frame] of frames.entries()) {
        this.queue.put({ requestId, segmentId: requestId, frame, final: index === frames.length - 1 });
      }
    } catch (error) {
      // LiveKit cancels speech when the user interrupts. ChunkedStream treats any
      // thrown AbortError as a fatal TTS failure, so finish requested cancellation
      // quietly; a real synthesis timeout or model failure must still propagate.
      if (!this.abortSignal.aborted) throw error;
    } finally { this.queue.close(); }
  }
}
