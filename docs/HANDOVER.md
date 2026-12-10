# MetaMate — live development checkpoint

Initial template — no repository inspected or development verified. Update after each task or 30 minutes. Never store secret values. Each owner edits their own section; D2 reconciles integration.

## Integration snapshot (D2)
- Last updated UTC: 2026-12-10T20:10:34Z
- Branch / checkpoint commit: `main` / `008054c` (verified T01 implementation; this metadata update follows)
- Current phase/gate: Phase 1 / T01 verified; T02 next
- Remaining time to deadline: approximately 16 hours 50 minutes at checkpoint
- Current startup/test status: frozen install and local CI pass; 15/15 tests pass. Built API starts and `/health` responds. Full demo startup remains unavailable because agent, web and demo-product workspaces do not exist.
- Shared contract changes / pending PRs: F02 added `@metamate/shared` API/browser/socket/lifecycle contracts; no remote or PR is configured
- Next integration gate: G1
- Exact next action: execute T02 worker pairing, authenticated Socket.IO connection, heartbeat/lease state and browser-command correlation with unauthorized/wrong-worker rejection tests

## D1 — Extension & AI
- Branch / checkpoint:
- Current task ID / status: F04 / TODO (after F01)
- Completed verified IDs / evidence references:
- Changed files / pending changes:
- Last actual test command / result:
- Blockers / required approvals or env NAMES only:
- Next eligible task / dependency / acceptance check:
- Exact resume command or action:

## D2 — Backend & Integration
- Branch / checkpoint: `main` / `008054c` (verified T01 implementation)
- Current task ID / status: T01 / VERIFIED
- Completed verified IDs / evidence references: F01 / F01-20261210-01; F02 / F02-20261210-01; F03 / F03-20261210-01; T01 / T01-20261210-01
- Partially implemented task IDs: none
- Pending task IDs: T02, T05, C01, C02, C04, H01, H02, H05, D2 portion of H06, P03, P04, and release/integration tasks after their dependencies
- Changed files / pending changes: `apps/api/**`, API contract/status/evidence docs, `packages/shared/package.json`, workspace package/TypeScript metadata and `pnpm-lock.yaml`
- Last actual test command / result: built API `/health` smoke passed after `pnpm run ci` passed lint, strict typecheck, 15/15 tests and build
- Blockers / required approvals or env NAMES only: role placeholder was unresolved, so Integration/D2 ownership was used. No Git remote is configured, so push is unavailable. Required names: `NODE_ENV`, `PORT`, `DATABASE_URL`, `PUBLIC_APP_URL`, `ALLOWED_ORIGINS`, `AUTH_SECRET`, `WORKER_PAIRING_SECRET`, `AGENT_SERVICE_SECRET`, `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, `LIVEKIT_AGENT_NAME`, `AI_PROVIDER`, `AI_MODEL`, `AI_API_KEY`, `MAX_CONCURRENT_SESSIONS`, `MAX_SESSION_DURATION_SECONDS`, `MAX_BROWSER_ACTIONS`, `MAX_DISCOVERY_STEPS`, `TRANSCRIPT_RETENTION_DAYS`, `VITE_API_URL`, `VITE_LIVEKIT_URL`.
- Next eligible task / dependency / acceptance check: T02 / T01 verified / authenticated worker-to-API round trip succeeds; invalid token, wrong workspace/worker and mismatched browser result are rejected
- Exact resume command or action: extend shared worker pairing contracts and API tables; add Socket.IO server auth, bounded heartbeat lease and command broker correlation; use Socket.IO client integration tests for valid and negative cases

## FE — Designer / Frontend
- Branch / checkpoint:
- Current task ID / status: F05 / TODO (after F01)
- Completed verified IDs / evidence references:
- Changed files / pending changes:
- Last actual test command / result:
- Blockers / required approvals or env NAMES only:
- Next eligible task / dependency / acceptance check:
- Exact resume command or action:

## Decisions / limitations log
| Date | Owner | Decision or limitation | Impact / next action |
|---|---|---|---|
| Initial | Plan | MV3 requires operator capture activation; local worker only | Test early; do not claim unattended 24/7 |
| Initial | Plan | Payment and store publication deferred | Focus on core journey |
| 2026-12-10 | D2 | The supplied role remained `[D1 / D2 / FE / Integration]`; this session proceeded as Integration/D2 because F01 was the only dependency-free task | Confirm owner before making any D1/FE-owned changes |
| 2026-12-10 | D2 | No application implementation or Git history existed; continuity documents were the complete repository | F01 created foundation only; absence of feature packages/tests is not feature evidence |
| 2026-12-10 | D2 | F02 uses Zod 4.1.12 and strict objects for untrusted wire envelopes | Future apps import `@metamate/shared`; server authorization remains separate and is not implied by schema validation |
| 2026-12-10 | D2 | F03 CI is verified only through its local equivalent; no Git remote exists | An authorized administrator must configure a private remote, required review/CI protection and verify the hosted workflow before release |
| 2026-12-10 | D2 | `start:demo` and `seed:demo` intentionally fail with prerequisite details until their owned app tasks exist | Prevents a missing application from being reported as a successful demo startup |
| 2026-12-10 | D2 | T01 uses Drizzle 0.45.4 with `@libsql/client` 0.18.0 for local SQLite | better-sqlite3 13.2.0 had no Node 26 prebuild and could not compile without Visual Studio C++; libSQL preserved SQLite/Drizzle and passed migrations/auth tests |
| 2026-12-10 | D2 | T01 seeds only fictional workspace/employee data and no login credential | An authorized local operator must provision a user/password outside Git; secrets remain environment-only |
