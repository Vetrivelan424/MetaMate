# MetaMate voice agent

The voice pipeline is microphone → Gemini Transcribe → Gemini text LLM and scoped browser tools → local Kokoro → LiveKit audio. Kokoro provides speech output only. Gemini recognition/conversation and LiveKit can still incur charges; this does not make the whole call free.

The pinned LiveKit Google plugin supplies transcription and text tool calling. The agent uses `kokoro-js` to run the quantized Kokoro model locally and publishes 24 kHz mono PCM through LiveKit. Native-audio Live models must not be used as `AI_MODEL` in this pipeline; separate TTS support has [documented restrictions](https://docs.livekit.io/agents/models/realtime/gemini/#usage-with-separate-tts).

## Local setup

No Docker service is required. On first synthesis the model is downloaded from Hugging Face into the system temporary directory; allow time and network access for the initial download. Subsequent requests use the cached model while it remains on disk.

Keep the existing Google and LiveKit credentials in the ignored root `.env`. Configure these non-secret settings:

```dotenv
AI_PROVIDER=GOOGLE_GEMINI
AI_MODEL=gemini-3.1-flash-lite
GEMINI_STT_MODEL=gemini-transcribe-1
TTS_PROVIDER=KOKORO
KOKORO_VOICE=af_heart
KOKORO_SPEED=1
KOKORO_TIMEOUT_MS=60000
```

```powershell
pnpm --filter @metamate/agent provider:check
pnpm start:demo
```

The provider check fetches Gemini model metadata, requests a small real Gemini tool call without executing it, and generates a short real Kokoro utterance. It can incur Gemini text inference charges. There is no fallback to paid Gemini audio. Restart the agent after changing `.env`.

## Concerns and verification

- Kokoro weights and the upstream library use Apache 2.0; retain the relevant notices when redistributing. Review the [model card](https://huggingface.co/hexgrad/Kokoro-82M), [library](https://github.com/hexgrad/kokoro), and [server wrapper](https://github.com/remsky/Kokoro-FastAPI) as separate dependencies.
- Local CPU synthesis uses RAM and compute. Response speed and cold-start delay need measurement on the demo laptop.
- Voice/language quality varies. The default `af_heart` voice and recognition settings target English. Tamil and other languages must not be promised without a suitable model/voice and actual testing; check upstream language support.
- This pipeline transcribes completed speech segments before producing text/tool responses. Its latency and interruptions can differ from Gemini's native-audio Live pipeline. Interruption and goal-change acceptance remain C06.
- Microphone audio still goes to Gemini under the consented demo flow; adding local TTS does not make the call fully offline/private.
- The HTTP fixture tests cover the older server adapter, not the Node implementation. Provider checks do not prove audible quality, a LiveKit speech exchange or spoken browser navigation. C05 stays unchecked until the actual natural-spoken acceptance passes.
