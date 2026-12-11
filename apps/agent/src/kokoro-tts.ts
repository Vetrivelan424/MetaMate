import { randomUUID } from "node:crypto";

import { AudioByteStream, tts, type APIConnectOptions } from "@livekit/agents";
import type { AudioFrame } from "@livekit/rtc-node";

import type { loadAgentConfig } from "./config.js";

type KokoroOptions = Pick<ReturnType<typeof loadAgentConfig>,
  "KOKORO_BASE_URL" | "KOKORO_VOICE" | "KOKORO_SPEED" | "KOKORO_TIMEOUT_MS">;

/** Kokoro-FastAPI returns signed 16-bit little-endian PCM at 24 kHz, mono. */
export class KokoroTTS extends tts.TTS {
  label = "kokoro.TTS";
  private readonly lifetime = new AbortController();

  constructor(readonly options: KokoroOptions) {
    super(24_000, 1, { streaming: false });
  }

  override get model() { return "kokoro"; }
  override get provider() { return "local-kokoro"; }

  synthesize(text: string, connOptions?: APIConnectOptions, abortSignal?: AbortSignal) {
    const signal = AbortSignal.any([this.lifetime.signal, ...(abortSignal ? [abortSignal] : [])]);
    signal.throwIfAborted();
    return new KokoroStream(text, this, connOptions, signal);
  }

  stream(): tts.SynthesizeStream {
    // LiveKit wraps non-streaming providers in its sentence tokenizer/stream adapter.
    throw new Error("Use LiveKit's TTS stream adapter for Kokoro");
  }

  override close(): Promise<void> { this.lifetime.abort(); return Promise.resolve(); }
}

class KokoroStream extends tts.ChunkedStream {
  label = "kokoro.ChunkedStream";

  constructor(text: string, private readonly kokoro: KokoroTTS,
    connOptions?: APIConnectOptions, abortSignal?: AbortSignal) {
    super(text, kokoro, connOptions, abortSignal);
  }

  protected async run() {
    const options = this.kokoro.options;
    const signal = AbortSignal.any([this.abortSignal, AbortSignal.timeout(options.KOKORO_TIMEOUT_MS)]);
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
    let response: Response | undefined;
    try {
      response = await fetch(`${options.KOKORO_BASE_URL}/audio/speech`, {
        method: "POST", redirect: "error", signal,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ model: "kokoro", input: this.inputText,
          voice: options.KOKORO_VOICE, speed: options.KOKORO_SPEED,
          response_format: "pcm", stream: true }),
      });
      if (!response.ok) throw new Error(`Kokoro speech failed (HTTP ${String(response.status)})`);
      const contentType = response.headers.get("content-type")?.split(";")[0]?.trim();
      if (!["audio/pcm", "audio/raw", "application/octet-stream"].includes(contentType ?? "")) {
        throw new Error("Kokoro must return raw 24 kHz mono PCM");
      }
      if (!response.body) throw new Error("Kokoro returned no audio body");
      reader = response.body.getReader();
      const bytes = new AudioByteStream(this.kokoro.sampleRate, this.kokoro.numChannels);
      const requestId = randomUUID();
      let pending: AudioFrame | undefined;
      let byteCount = 0;
      const emit = (frame: AudioFrame) => {
        if (pending) this.queue.put({ requestId, segmentId: requestId, frame: pending, final: false });
        pending = frame;
      };
      // Network chunks can split an individual PCM sample. Keep the extra byte until the next chunk.
      let tail = new Uint8Array(0);
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        signal.throwIfAborted();
        byteCount += value.byteLength;
        const chunk = new Uint8Array(tail.byteLength + value.byteLength);
        chunk.set(tail); chunk.set(value, tail.byteLength);
        const length = chunk.byteLength - chunk.byteLength % 2;
        for (const frame of bytes.write(chunk.slice(0, length).buffer)) emit(frame);
        tail = chunk.slice(length);
      }
      signal.throwIfAborted();
      if (!byteCount || tail.byteLength) throw new Error("Kokoro returned empty or incomplete PCM audio");
      for (const frame of bytes.flush()) emit(frame);
      if (pending) this.queue.put({ requestId, segmentId: requestId, frame: pending, final: true });
    } finally {
      if (reader) await reader.cancel().catch(() => undefined);
      else await response?.body?.cancel().catch(() => undefined);
      this.queue.close();
    }
  }
}
