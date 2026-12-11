import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AudioByteStream, tts, type APIConnectOptions } from "@livekit/agents";
import { env } from "@huggingface/transformers";
import { KokoroTTS as KokoroModel, type VoiceId } from "kokoro-js";
import type { loadAgentConfig } from "./config.js";

type Options = Pick<ReturnType<typeof loadAgentConfig>, "KOKORO_VOICE" | "KOKORO_SPEED" | "KOKORO_TIMEOUT_MS">;
let model: Promise<KokoroModel> | undefined;
// ONNX Runtime on Windows can fail on the deep pnpm dependency cache path.
env.cacheDir = join(tmpdir(), "metamate-models");

export class KokoroNodeTTS extends tts.TTS {
  label = "kokoro-node.TTS";
  private readonly lifetime = new AbortController();
  constructor(readonly options: Options) { super(24_000, 1, { streaming: false }); }
  override get model() { return "Kokoro-82M-v1.0-ONNX"; }
  override get provider() { return "local-kokoro-js"; }
  synthesize(text: string, connOptions?: APIConnectOptions, abortSignal?: AbortSignal) {
    const signal = AbortSignal.any([this.lifetime.signal, ...(abortSignal ? [abortSignal] : [])]);
    signal.throwIfAborted();
    return new KokoroNodeStream(text, this, connOptions, signal);
  }
  stream(): tts.SynthesizeStream { throw new Error("Use LiveKit's TTS stream adapter for Kokoro"); }
  override close(): Promise<void> { this.lifetime.abort(); return Promise.resolve(); }
}

class KokoroNodeStream extends tts.ChunkedStream {
  label = "kokoro-node.ChunkedStream";
  constructor(text: string, private readonly kokoro: KokoroNodeTTS, options?: APIConnectOptions, signal?: AbortSignal) {
    super(text, kokoro, options, signal);
  }
  protected async run() {
    const signal = AbortSignal.any([this.abortSignal, AbortSignal.timeout(this.kokoro.options.KOKORO_TIMEOUT_MS)]);
    try {
      model ??= KokoroModel.from_pretrained("onnx-community/Kokoro-82M-v1.0-ONNX", { dtype: "q8", device: "cpu" })
        .catch((error: unknown) => { model = undefined; throw error; });
      const engine = await model;
      signal.throwIfAborted();
      const audio = await engine.generate(this.inputText, {
        voice: this.kokoro.options.KOKORO_VOICE as VoiceId, speed: this.kokoro.options.KOKORO_SPEED,
      });
      signal.throwIfAborted();
      if (audio.sampling_rate !== 24_000 || !audio.audio.length) throw new Error("Kokoro returned invalid audio");
      const pcm = new ArrayBuffer(audio.audio.length * 2);
      const view = new DataView(pcm);
      audio.audio.forEach((sample, i) => view.setInt16(i * 2, Math.round(Math.max(-1, Math.min(1, sample)) * 32767), true));
      const bytes = new AudioByteStream(24_000, 1);
      const frames = [...bytes.write(pcm), ...bytes.flush()];
      const requestId = randomUUID();
      for (const [index, frame] of frames.entries()) {
        this.queue.put({ requestId, segmentId: requestId, frame, final: index === frames.length - 1 });
      }
    } finally { this.queue.close(); }
  }
}
