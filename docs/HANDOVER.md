# MetaMate — live development checkpoint

Verified implementation checkpoint. Never store secret values. Each owner edits their own section; D2 reconciles integration.

## Integration snapshot (D2)
- Last updated UTC: 2026-12-10T22:14:58Z
- Branch / checkpoint commit: `main` / `c8d1928` (verified H01 implementation; documentation checkpoint follows)
- Current phase/gate: Phase 3 / H01 verified; H02 is the next dependency-ready D2 task
- Remaining time to deadline: approximately 14 hours 15 minutes at checkpoint
- Current startup/test status: frozen install and local CI pass; 32/32 tests pass. H01 internal SQLite availability and conflict tests pass; newly seeded expert is offline until configured. C04 assigned one local worker; T05 separately verified a real LiveKit room/Chrome participant. Full demo startup remains unavailable because agent and web workspaces do not exist; no same-call human join is claimed.
- Shared contract changes / pending PRs: no C02 shared-contract changes; `origin` is configured but no authorized target branch or PR was identified. Do not push `main` by assumption.
- Next integration gate: G1
- Exact next action: implement H02 consented escalation, expertise-based owner assignment, expiring invite accept/decline, and same-session expert token; verify presence from LiveKit server state, not client claims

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
- Branch / checkpoint: `main` / `c8d1928` (verified H01 implementation)
- Current task ID / status: H01 / VERIFIED; H02 / IN_PROGRESS preflight
- Completed verified IDs / evidence references: F01 / F01-20261210-01; F02 / F02-20261210-01; F03 / F03-20261210-01; T01 / T01-20261210-01; T02 / T02-20261211-01; T05 / T05-20261211-01; C01 / C01-20261211-01; C02 / C02-20261211-01; C04 / C04-20261211-01; H01 / H01-20261211-01
- Partially implemented task IDs: none
- Pending task IDs: H02 (next), H05, D2 portion of H06, P03, P04, and release/integration tasks after dependencies
- Changed files / pending changes: H01 code/docs committed in `c8d1928`: `apps/api/{drizzle,src/app.ts,src/database/{schema,seed}.ts,src/modules/calendar,tests/experts.integration.test.ts}`, `packages/shared/src/{calendar,index}.ts`, `docs/API-CONTRACT.md`. Current checkpoint docs: `docs/{EXECUTION-PLAN,HANDOVER,TEST-RESULTS}.md`. No other contributor files were changed.
- Last actual test command / result: `pnpm run ci` passed lint, strict typecheck, 32/32 tests and build. T05 live smoke and frozen install passed previously. Windows/libSQL test cleanup logs an EPERM temp-file warning after assertions pass.
- Current errors / blockers / required env NAMES only: no current CI errors. C04's real local socket allocation used a provider stand-in; T05 separately used the real LiveKit provider. No AI agent process joined, no media track was published, and no separate remote device was tested. Role placeholder remains unresolved, so Integration/D2 ownership continues. Git remote `origin` exists; `main` is not an explicitly authorized push target. Environment names for full stack: `NODE_ENV`, `PORT`, `DATABASE_URL`, `PUBLIC_APP_URL`, `ALLOWED_ORIGINS`, `AUTH_SECRET`, `WORKER_PAIRING_SECRET`, `AGENT_SERVICE_SECRET`, `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, `LIVEKIT_AGENT_NAME`, `AI_PROVIDER`, `AI_MODEL`, `AI_API_KEY`, `MAX_CONCURRENT_SESSIONS`, `MAX_SESSION_DURATION_SECONDS`, `MAX_BROWSER_ACTIONS`, `MAX_DISCOVERY_STEPS`, `TRANSCRIPT_RETENTION_DAYS`, `VITE_API_URL`, `VITE_LIVEKIT_URL`, `LOGIFLOW_PORT`, `LOGIFLOW_DATABASE_URL`, `LOGIFLOW_DEMO_EMAIL`, `LOGIFLOW_DEMO_PASSWORD`.
- Next eligible task / dependency / acceptance check: H02 / H01 and C04 verified / scoped expiring invitation and actual expert participant presence confirmed in the original LiveKit room.
- Exact resume command or action: add invitation schema/service and consented escalation route, bind assigned employee and session room, issue expert token only after authenticated acceptance, then use server-side participant query to mark joined. If no authorized human can join, keep H02 unchecked and record the exact live-verification blocker.

### Task transitions (2026-12-11, Integration/D2)
- T02 / D2 / VERIFIED. Started from clean `main` at `21c549c`; frozen install and `pnpm run ci` passed after implementation (`30b465c`). Evidence: T02-20261211-01.
- T05 / D2 / BLOCKED for live acceptance, not checked: no `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, `LIVEKIT_AGENT_NAME` present; real room and participant connection require approved configuration/operator. No LiveKit code has been implemented or falsely tested.
- C01 / D2 / IN_PROGRESS preflight. Dependency T01 verified. Intended check: migrate isolated SQLite; register product/authorized domain as admin; issue scoped demo link; resolve metadata; revoke and verify denied; reject invalid/expired/cross-tenant links. Run root lint, typecheck, test and build.
- C01 / D2 / VERIFIED. Implemented in `73d9e48`; root CI passed 20/20 tests. Evidence: C01-20261211-01. Link metadata is functional; demo start is not yet implemented.
- C02 / D2 / IN_PROGRESS preflight. Dependency T01 verified. Intended check: login to functional LogiFlow with an operator-provisioned sandbox credential, navigate shipments/details, apply and clear status filters, confirm persisted synthetic records across restart. Run automated tests and manual browser flow. No fake credentials or product activity.
- C02 / D2 / VERIFIED. Implemented in `089c2b6`; functional local Chrome flow, SQLite persistence, startup smoke, frozen install and 23/23 CI tests passed. Evidence: C02-20261211-01. The browser test uses runtime-generated synthetic credentials, not operator/live product credentials.
- T05 / D2 / IN_PROGRESS preflight. Dependency T01 verified. Local ignored `.env` now contains non-empty LiveKit variable names; provider validity and permission remain unverified. Intended check: SDK-compatible room creation, restricted token assertions, explicit dispatch proof and actual participant connection. Do not check T05 for token-only tests.
- T05 / D2 / VERIFIED. Implemented in `872da5c`; real provider smoke created ephemeral room, recorded explicit dispatch, connected Chrome and confirmed server-side presence. CI passed 26/26; evidence: T05-20261211-01. No claim that agent joined, spoke or published media.
- C04 / D2 / IN_PROGRESS preflight. Dependencies C01, T02, T05 verified. Intended check: atomically reserve exactly one ready worker for a validated guest link; concurrent starts must reject; persist one session/room and authorize scoped tokens by role. Run integration race/security tests and root CI.
- C04 / D2 / VERIFIED. Implemented in `906c516`; 201/409 concurrent starts against a real local worker socket, exactly one assignment event, consent/guest/worker token authorization and provider-failure rollback tests passed. Evidence: C04-20261211-01. Session remains `preparing` until media/agent evidence exists.
- H01 / D2 / IN_PROGRESS preflight. Dependency T01 verified. Intended check: persist employee expertise, presence and UTC working hours; derive actual available slots excluding conflicting persisted bookings and choose the right expert. Run SQLite integration conflict tests and root CI.
- H01 / D2 / VERIFIED. Implemented in `c8d1928`; internal availability, expertise, conflict and tenant tests passed; CI 32/32. Evidence: H01-20261211-01. No external calendar availability is claimed.
- H02 / D2 / IN_PROGRESS preflight. Dependencies H01 and C04 verified. Intended check: consented escalation and right available owner, expiring invitation, accept/decline, expert token for the existing room, and provider-confirmed participant presence. Do not check for token-only or simulated join tests.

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
| 2026-12-10 | D2 | T02 authenticates worker sockets with a one-hour scoped, hashed service credential and 20-second heartbeat lease | A paired worker is bound to one workspace/product/origin; C04 must persist session allocation before invoking the internal command gateway |
| 2026-12-10 | D2 | T05 real LiveKit acceptance cannot run without approved LiveKit configuration and operator participant | Keep T05 unchecked; continue independent C01. Do not equate local token/unit tests with a live media connection |
| 2026-12-10 | D2 | C01 guest link is a hashed, expiring bearer grant and reports `canStart:false` until worker, agent and capture are real | Link resolution is not a live-demo claim; C04/C07 must supply session allocation/entry and update readiness from actual services |
| 2026-12-10 | D2 | C02 uses an isolated LogiFlow sandbox with synthetic SQLite records and a runtime-provisioned account | Local Chrome verified the actual product flow; this is not evidence of external LiveKit media, AI, or general third-party product support |
| 2026-12-10 | D2 | T05 uses LiveKit SDK 2.20.2 and client SDK 2.26.3 for an ephemeral real-provider smoke | Room/dispatch/participant connection passed; dispatch receipt is not agent presence and C04 must authorize all token issuance |
| 2026-12-10 | D2 | C04 starts in `preparing` after reserving a worker and requesting an agent dispatch; readiness still reports unverified agent/capture | FE/agent must not present this as a live call. C05/T06 and G2 must prove media and actual agent behavior before a `live` claim |
| 2026-12-10 | D2 | H01 uses a persisted internal SQLite calendar; seeded fictional employee starts offline on new databases | An authorized operator must set presence and UTC windows. Slots are advisory until H05 transactional booking; external calendars are not connected |
