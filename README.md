# MetaMate

MetaMate is an extension-first platform for live, outcome-focused product demonstrations with an AI teammate and same-call human expertise. This repository is under active hackathon development. Checked items in `docs/EXECUTION-PLAN.md` are the only verified capabilities; the product is not yet a runnable end-to-end demo.

## Prerequisites

- Node.js 22 or newer (the repository currently permits versions below 27)
- pnpm 10.12.4
- Git
- Provider credentials only when the owning task reaches a real LiveKit or AI integration; never commit values

If pnpm is not installed, use an approved package-manager installation method such as `npm install --global pnpm@10.12.4`. Do not substitute npm or Yarn for workspace operations.

## Foundation setup

```powershell
Copy-Item .env.example .env
pnpm install --frozen-lockfile
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

Populate only the local `.env` values needed by the current task. The committed example contains names and safe defaults, never credentials.

## Root commands

| Command | Current behavior |
|---|---|
| `pnpm dev` | Runs every workspace `dev` script in parallel when app packages exist. |
| `pnpm lint` | Lints root scripts and every workspace with a lint script. |
| `pnpm typecheck` | Runs strict type checking in every workspace. |
| `pnpm test` | Runs every workspace test suite. |
| `pnpm build` | Builds every workspace with a build script. |
| `pnpm run ci` | Runs lint, typecheck, test and build in CI order. |
| `pnpm seed:demo` | Loads local `.env`, migrates and seeds the functional LogiFlow SQLite sandbox. |
| `pnpm provision:demo-admin` | Loads local `.env` and provisions the fictional workspace administrator for Product Studio. |
| `pnpm provision:demo-expert` | Loads local `.env`, provisions the fictional employee account, and links it to the expert directory. Presence stays offline. |
| `pnpm start:demo` | Loads local `.env` and starts API, agent, web and LogiFlow development services. This is not yet a verified complete AI journey. |

## Functional LogiFlow sandbox

C02 provides a standalone synthetic product at `http://localhost:5174` with actual login, shipment list/filter/detail and persisted status reports. Set `LOGIFLOW_DEMO_EMAIL` and `LOGIFLOW_DEMO_PASSWORD` (12+ characters) privately in the process environment. `LOGIFLOW_DATABASE_URL` defaults to `file:./data/logiflow.db` relative to the process working directory. The committed `.env.example` is a names-only template; pnpm does not automatically load `.env` into the shell.

Run `pnpm seed:demo` after setting those variables in the ignored root `.env`. The seed is idempotent and does not rotate an existing password on restart. For an isolated sandbox reset, coordinate with its owner before touching the SQLite file. `pnpm --filter @metamate/demo-product browser:smoke` launches local Chrome with runtime-generated synthetic credentials and verifies login, filtering, details, reports and logout; it never touches an external product.

For Product Studio, set `METAMATE_ADMIN_EMAIL` and `METAMATE_ADMIN_PASSWORD` (12+ characters) in the ignored `.env`, run `pnpm provision:demo-admin`, then `pnpm start:demo`. Starting the API also requires 32+ character local `AUTH_SECRET`, `WORKER_PAIRING_SECRET`, and `AGENT_SERVICE_SECRET` values, plus configured LiveKit variables. Sign in at `/studio` using workspace ID `workspace_logiflow`, register the approved LogiFlow origin, pair the worker, and copy its one-hour pairing token. The extension must be built with `pnpm --filter @metamate/extension build` and loaded separately from `apps/extension/dist` in Chrome Developer Mode. In its Options page, select the signed-in LogiFlow tab and enter the pairing details shown by Product Studio. A guest link can then open in an ordinary browser; an available worker reserves a real LiveKit room and the guest joins in `preparing` state. The operator must click the MetaMate toolbar action on the selected product tab to publish its screen.

For the human handoff rehearsal, set `METAMATE_EXPERT_EMAIL=ava.patel@example.test` and a private 12+ character `METAMATE_EXPERT_PASSWORD`, then run `pnpm provision:demo-expert`. Configure Ava Patel's presence and UTC availability through the authenticated expert API before asking for help; provisioning alone leaves her offline. The consenting guest can request a product expert from the meeting page. The assigned employee signs in at `/expert` on another device with workspace ID `workspace_logiflow`, accepts the five-minute invitation, and joins the original LiveKit room. The guest sees “Joined this call” only after provider presence is verified. The invitation is delivered through the in-app inbox, so the employee must have that page open. A real human rehearsal has not yet passed.

The API requires `ALLOWED_ORIGINS` to include the exact web origin. `VITE_API_URL` and `VITE_LIVEKIT_URL` are public browser URLs; `start:demo` derives them from `PORT` and `LIVEKIT_URL` if the Vite values are empty. The agent uses `METAMATE_API_URL` to reach the API from its server process; it defaults to local `127.0.0.1` at `PORT`. Set `AI_PROVIDER=GOOGLE_GEMINI`, `AI_MODEL=gemini-3.1-flash-lite`, `GEMINI_STT_MODEL=gemini-transcribe-1`, and `GOOGLE_API_KEY` in ignored `.env`. Speech output uses local Kokoro through `kokoro-js` without Docker; the first run downloads a model. Gemini still handles recognition and text/tool conversation and can incur charges. Its browser tools remain scoped to one session and verify actions through the paired extension. End-to-end spoken navigation and human takeover remain unverified. See [local voice setup](apps/agent/README.md), the checklist and test evidence before presenting those capabilities.

## Continuity and architecture

Start with `AGENTS.md`, then read `docs/MASTER-PROMPT.md`, `docs/EXECUTION-PLAN.md`, `docs/HANDOVER.md`, and `docs/TEST-RESULTS.md`. Architecture and wire boundaries are in `docs/ARCHITECTURE.md`, `docs/API-CONTRACT.md`, and `docs/SOCKET-EVENTS.md`. Contribution and branch rules are in `docs/CONTRIBUTING.md`.
