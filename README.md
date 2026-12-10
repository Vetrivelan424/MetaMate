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
| `pnpm seed:demo` | Migrates and idempotently seeds the functional LogiFlow SQLite sandbox; requires `LOGIFLOW_DEMO_EMAIL` and `LOGIFLOW_DEMO_PASSWORD` in the shell. |
| `pnpm start:demo` | Starts required app `dev` scripts after all app scaffold tasks exist; still exits because agent and web workspaces are missing. |

## Functional LogiFlow sandbox

C02 provides a standalone synthetic product at `http://localhost:5174` with actual login, shipment list/filter/detail and persisted status reports. Set `LOGIFLOW_DEMO_EMAIL` and `LOGIFLOW_DEMO_PASSWORD` (12+ characters) privately in the process environment. `LOGIFLOW_DATABASE_URL` defaults to `file:./data/logiflow.db` relative to the process working directory. The committed `.env.example` is a names-only template; pnpm does not automatically load `.env` into the shell.

Run `pnpm seed:demo` and `pnpm --filter @metamate/demo-product dev` from the repository root after setting those variables. The seed is idempotent and does not rotate an existing password on restart. For an isolated sandbox reset, coordinate with its owner before touching the SQLite file. `pnpm --filter @metamate/demo-product browser:smoke` launches local Chrome with runtime-generated synthetic credentials and verifies login, filtering, details, reports and logout; it never touches an external product. The API/agent/extension live demo remains incomplete.

The unpacked extension must be built and loaded separately in Chrome Developer Mode. Required local capture activation and provider setup will be documented by their owning tasks; F03 does not claim those integrations exist.

## Continuity and architecture

Start with `AGENTS.md`, then read `docs/MASTER-PROMPT.md`, `docs/EXECUTION-PLAN.md`, `docs/HANDOVER.md`, and `docs/TEST-RESULTS.md`. Architecture and wire boundaries are in `docs/ARCHITECTURE.md`, `docs/API-CONTRACT.md`, and `docs/SOCKET-EVENTS.md`. Contribution and branch rules are in `docs/CONTRIBUTING.md`.
