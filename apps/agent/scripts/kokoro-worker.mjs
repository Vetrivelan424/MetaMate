import { parentPort } from "node:worker_threads";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { env, AutoTokenizer, StyleTextToSpeech2Model } from "@huggingface/transformers";
import { KokoroTTS } from "kokoro-js";

env.cacheDir = join(tmpdir(), "metamate-models");
const modelId = "onnx-community/Kokoro-82M-v1.0-ONNX";
let engine;
let pending = Promise.resolve();

parentPort.on("message", (request) => {
  pending = pending.then(async () => {
    try {
      if (!engine) {
        const [model, tokenizer] = await Promise.all([
          StyleTextToSpeech2Model.from_pretrained(modelId, {
            dtype: "q8", device: "cpu",
            session_options: { intraOpNumThreads: 1, interOpNumThreads: 1 },
          }),
          AutoTokenizer.from_pretrained(modelId),
        ]);
        engine = new KokoroTTS(model, tokenizer);
      }
      const audio = await engine.generate(request.text, { voice: request.voice, speed: request.speed });
      parentPort.postMessage({ id: request.id, audio: audio.audio, sampleRate: audio.sampling_rate }, [audio.audio.buffer]);
    } catch (error) {
      parentPort.postMessage({ id: request.id, error: error instanceof Error ? error.message : "Local synthesis failed" });
    }
  });
});
