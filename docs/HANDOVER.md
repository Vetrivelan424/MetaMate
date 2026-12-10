# MetaMate — live development checkpoint

Initial template — no repository inspected or development verified. Update after each task or 30 minutes. Never store secret values. Each owner edits their own section; D2 reconciles integration.

## Integration snapshot (D2)
- Last updated UTC: 2026-12-10T19:25:48Z
- Branch / checkpoint commit: `main` / `ef23ab5`; F03 checkpoint pending commit
- Current phase/gate: Phase 0 complete for D2 / T01 next
- Remaining time to deadline: approximately 17 hours 35 minutes at checkpoint
- Current startup/test status: frozen install and root lint/typecheck/test/build pass; shared package has 8 passing contract tests and a verified runtime export. No app packages exist yet.
- Shared contract changes / pending PRs: F02 added `@metamate/shared` API/browser/socket/lifecycle contracts; no remote or PR is configured
- Next integration gate: G1
- Exact next action: execute T01 by scaffolding `apps/api`, implementing SQLite/Drizzle migrations, seeded fictional tenant data, workspace auth and scoped service principals with tenant-isolation tests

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
- Branch / checkpoint: `main` / `ef23ab5`; F03 checkpoint pending commit
- Current task ID / status: F03 / VERIFIED
- Completed verified IDs / evidence references: F01 / F01-20261210-01; F02 / F02-20261210-01; F03 / F03-20261210-01
- Partially implemented task IDs: none
- Pending task IDs: T01, T02, T05, C01, C02, C04, H01, H02, H05, D2 portion of H06, P03, P04, and release/integration tasks after their dependencies
- Changed files / pending changes: `.gitattributes`, `.github/workflows/ci.yml`, `README.md`, `docs/CONTRIBUTING.md`, `scripts/start-demo.mjs`, `scripts/seed-demo.mjs`, root scripts and checkpoint documents
- Last actual test command / result: `pnpm run ci` passed lint, typecheck, 8/8 tests, and build; `start:demo` prerequisite guard produced the expected explicit failure
- Blockers / required approvals or env NAMES only: role placeholder was unresolved, so Integration/D2 ownership was used. No Git remote is configured, so push is unavailable. Required names: `NODE_ENV`, `PORT`, `DATABASE_URL`, `PUBLIC_APP_URL`, `ALLOWED_ORIGINS`, `AUTH_SECRET`, `WORKER_PAIRING_SECRET`, `AGENT_SERVICE_SECRET`, `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, `LIVEKIT_AGENT_NAME`, `AI_PROVIDER`, `AI_MODEL`, `AI_API_KEY`, `MAX_CONCURRENT_SESSIONS`, `MAX_SESSION_DURATION_SECONDS`, `MAX_BROWSER_ACTIONS`, `MAX_DISCOVERY_STEPS`, `TRANSCRIPT_RETENTION_DAYS`, `VITE_API_URL`, `VITE_LIVEKIT_URL`.
- Next eligible task / dependency / acceptance check: T01 / F02 verified / migrations and auth tests pass, including a cross-tenant rejection and scoped service-token rejection
- Exact resume command or action: create the API workspace and config validation; define Drizzle SQLite schema/migrations and seed; implement password/session and service-principal authentication boundaries; test migrations, valid auth and tenant/service-scope rejection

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
