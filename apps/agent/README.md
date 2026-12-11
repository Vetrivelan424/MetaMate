# MetaMate voice agent

The voice pipeline is microphone → Gemini Transcribe → Gemini text LLM and scoped browser tools → local Kokoro → LiveKit audio. Kokoro provides speech output only. Gemini recognition/conversation and LiveKit can still incur charges; this does not make the whole call free.

The existing pinned LiveKit Google plugin supplies transcription and text tool calling. No extra JavaScript TTS package is needed: the server adapter sends text to the local Kokoro-FastAPI service and publishes its 24 kHz mono PCM through LiveKit. Native-audio Live models must not be used as `AI_MODEL` in this pipeline; separate TTS support has [documented restrictions](https://docs.livekit.io/agents/models/realtime/gemini/#usage-with-separate-tts).

## Local setup

Start Docker Desktop with its Linux container engine. From the repository root:

```powershell
docker compose -f apps/agent/compose.kokoro.yaml up -d
docker compose -f apps/agent/compose.kokoro.yaml ps
```

The CPU image is pinned to Kokoro-FastAPI v0.10.0 and its immutable manifest digest. It binds only to `127.0.0.1:8880`. The first download and warm-up need disk space, network access and time. No project `.env` or credentials are mounted into the container. The agent runs on the host; if moved into a container, networking must be explicitly reviewed rather than pointing the current loopback URL at a public TTS host.

Keep the existing Google and LiveKit credentials in the ignored root `.env`. Configure these non-secret settings:

```dotenv
AI_PROVIDER=GOOGLE_GEMINI
AI_MODEL=gemini-3.1-flash-lite
GEMINI_STT_MODEL=gemini-transcribe-1
TTS_PROVIDER=KOKORO
KOKORO_BASE_URL=http://127.0.0.1:8880/v1
KOKORO_VOICE=af_heart
KOKORO_SPEED=1
KOKORO_TIMEOUT_MS=60000
```

```powershell
pnpm --filter @metamate/agent provider:check
pnpm start:demo
```

The provider check fetches Gemini model metadata, requests a small real Gemini tool call without executing it, and generates a short real Kokoro utterance. It can incur Gemini text inference charges. Metadata alone does not prove inference availability: `gemini-2.5-flash-lite` returned metadata HTTP 200 but inference HTTP 404 for this account, so the selected text model is `gemini-3.1-flash-lite`. A missing Kokoro service fails the speech check; there is no fallback to paid Gemini audio. `start:demo` does not start Docker or Kokoro automatically. Restart the agent after changing `.env`.

Stop the local speech service when finished:

```powershell
docker compose -f apps/agent/compose.kokoro.yaml down
```

## Concerns and verification

- Kokoro weights and the upstream library use Apache 2.0; retain the relevant notices when redistributing. Review the [model card](https://huggingface.co/hexgrad/Kokoro-82M), [library](https://github.com/hexgrad/kokoro), and [server wrapper](https://github.com/remsky/Kokoro-FastAPI) as separate dependencies.
- Local CPU synthesis uses RAM and compute. Response speed and cold-start delay need measurement on the demo laptop. The service uses the CPU image because this machine reports Intel integrated graphics.
- Voice/language quality varies. The default `af_heart` voice and recognition settings target English. Tamil and other languages must not be promised without a suitable model/voice and actual testing; check upstream language support.
- This pipeline transcribes completed speech segments before producing text/tool responses. Its latency and interruptions can differ from Gemini's native-audio Live pipeline. Interruption and goal-change acceptance remain C06.
- Microphone audio still goes to Gemini under the consented demo flow; adding local TTS does not make the call fully offline/private.
- Contract tests use HTTP fixtures to check PCM framing, failures, timeouts and cancellation. They do not prove Kokoro model inference, audible quality, a LiveKit speech exchange or spoken browser navigation. C05 stays unchecked until the actual natural-spoken acceptance passes.
- At this checkpoint, Docker engine startup timed out, so real Kokoro synthesis is unverified. Gemini transcription of a synthetic speech fixture passed; `gemini-3.1-flash-lite` returned a tool call through ordinary REST inference, but the LiveKit plugin's streaming request timed out (also reproduced with a direct streaming request). Resolve streaming connectivity and rerun `provider:check` before live acceptance. These runtime failures are not covered by the passing local tests.
