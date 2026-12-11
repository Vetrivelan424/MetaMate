# MetaMate — live development checkpoint

Verified implementation checkpoint. Never store secret values. Each owner edits their own section; D2 reconciles integration.

## Integration snapshot (D2)
- Last updated UTC: 2026-12-11T00:34:00Z
- Branch / checkpoint commit: `main` / `3e8c174` before the T06 live checkpoint
- Current phase/gate: Phase 1 / T06 and T07 live media verified; G1 is now due and remains open pending an authenticated browser command round trip alongside the media. H02 remains implemented-unverified pending a human expert run.
- Remaining time to deadline: approximately 12 hours 26 minutes at checkpoint
- Current startup/test status: T06 operator-assisted Chrome capture published the actual LogiFlow tab to a real LiveKit room; a second browser rendered Shipments and then Reports after same-origin navigation. T07 remote camera/audio and synthetic screen test passed separately. Root CI passed lint, strict typecheck, 35/35 tests and build. No authenticated API-to-extension browser command round trip, speech, or human handover was demonstrated. `start:demo` has not been accepted as a full journey.
- Shared contract changes / pending PRs: no C02 shared-contract changes; `origin` is configured but no authorized target branch or PR was identified. Do not push `main` by assumption.
- Next integration gate: G1; all dependency tasks T02/T04/T05/T06/T07 are verified.
- Exact next action: connect the extension to the authenticated worker gateway, correlate an API-issued browser command to a fresh verified LogiFlow result while the actual tab media remains in the same room, and record G1 evidence. The user confirmed an expert device is available for later H02 acceptance.

## D1 — Extension & AI
- Branch / checkpoint: `main` / `3e8c174` before T06 live changes are committed
- Current task ID / status: T06 / VERIFIED (operator-assisted); next shared task G1 / IN_PROGRESS preflight, with all dependencies verified. Intended acceptance: real media and an authenticated API-to-extension browser command round trip on the integration machine.
- Completed verified IDs / evidence references: F04 / F04-20261211-01; T03 / T03-20261211-01; T04 / T04-20261211-01; T06 / T06-20261211-live.
- Changed files / pending changes: `apps/extension/{manifest.json,scripts/build.mjs,scripts/snapshot-smoke.mjs,src/setup,src/background/capture.ts,src/offscreen/index.ts}`, `apps/api/{package.json,tests/capture-live-operator.ts}` and D1/integration evidence docs await the T06 checkpoint commit.
- Last actual test command / result: `pnpm --filter @metamate/api run capture:live-operator` passed after a real toolbar click. LiveKit server saw worker screen publication; remote viewer decoded actual Shipments and Reports pages. Both ignored screenshots were visually inspected. Extension safety smoke passed. Root CI passed lint, strict typecheck, 35/35 tests and build after final T06 additions.
- Blockers / required approvals or env NAMES only: capture still requires local Chrome toolbar activation for each worker session. `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, `LIVEKIT_AGENT_NAME` are needed at runtime. No credentials stored in Git.
- Next eligible task / dependency / acceptance check: G1 / T02,T04,T05,T06,T07 verified / real LiveKit media remains visible during an authenticated, correlated browser command and fresh result.
- Exact resume command or action: inspect `WorkerGateway` and extension action routing, add scoped Socket.IO worker transport, then run a live integrated command against the designated LogiFlow tab. Keep G1 unchecked until observed.

## D2 — Backend & Integration
- Branch / checkpoint: `main` / `773bcc1` (H02 implementation committed; live acceptance pending)
- Current task ID / status: H02 / IMPLEMENTED_UNVERIFIED; human same-room acceptance BLOCKED
- Completed verified IDs / evidence references: F01 / F01-20261210-01; F02 / F02-20261210-01; F03 / F03-20261210-01; T01 / T01-20261210-01; T02 / T02-20261211-01; T05 / T05-20261211-01; C01 / C01-20261211-01; C02 / C02-20261211-01; C04 / C04-20261211-01; H01 / H01-20261211-01
- Partially implemented task IDs: H02 (API/invitation and automated same-room mechanics complete; human acceptance missing)
- Pending task IDs: H02 live verification (exact next), H05 (depends on H02), D2 portion of H06 (depends on D1 C05), P03/P04 (depend on G3), release/integration tasks (depend on G3/R01), and other owners' D1/FE tasks
- Changed files / pending changes: H02 code/docs committed in `773bcc1`: `apps/api/{drizzle,src/app.ts,src/database/schema.ts,src/modules/{handover,calendar},src/server.ts,tests/{invitations.integration.test,livekit-live-smoke}.ts}`, `packages/shared/src/{handover,index}.ts`, `docs/API-CONTRACT.md`. Current checkpoint docs: `docs/{EXECUTION-PLAN,HANDOVER,TEST-RESULTS}.md`. No other contributor files were changed.
- Last actual test command / result: `pnpm run ci` passed lint, strict typecheck, 35/35 tests and build. The updated LiveKit smoke passed real-provider prospect and expert-role automated Chrome connections in one room. Windows/libSQL test cleanup logs an EPERM temp-file warning after assertions pass.
- Current errors / blockers / required env NAMES only: no current CI errors. H02 human acceptance remains blocked by the missing FE expert meeting/accept flow; the user has confirmed an expert device is available when that flow is ready. Automated Chrome role connectivity is not a human handover. G1/G2/G3 remain unverified. User assigned all tracks for this session. Git remote `origin` exists; `main` is not an explicitly authorized push target. Runtime environment names remain in `.env.example`; do not store values in Git.
- Next eligible task / dependency / acceptance check: H02 live verification / H01 and C04 verified / an authorized employee accepts an expiring scoped invite and joins the original room while a prospect is present; LiveKit server confirms identity and guest status reflects actual join. FE H04 and meeting UI must exist for this operator run. No other P0 D2 task is dependency-ready until this or D1 C05/G3 advances.
- Exact resume command or action: provision/link an authorized employee account outside Git, set internal presence and UTC availability, start a real session with a ready worker, have that employee accept invite and join from a separate device, query `POST /api/v1/invitations/:id/verify-join` and guest invitation status, record sanitized evidence, then mark H02 only if passed; proceed to H05. Ask which branch is authorized before pushing any commit.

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
- H02 / D2 / IMPLEMENTED_UNVERIFIED. Implemented in `773bcc1`. CI passed 35/35 and automated Chrome connected prospect and expert-role participants to a real provider room. API invitation tests use provider stand-in; no human employee accepted/joined. Evidence: H02-20261211-code and H02-20261211-live. Keep unchecked. H05 remains dependency-blocked; no unrelated P0 D2 task is eligible until external/other-track state changes.

## FE — Designer / Frontend
- Branch / checkpoint: `main` / `e9dacaa` before T07 working tree checkpoint
- Current task ID / status: T07 / VERIFIED; next FE task is C07, dependent on C01/C04/T07, with a prospect starting a real session through a guest link.
- Completed verified IDs / evidence references: F05 / F05-20261211-01; T07 / T07-20261211-01.
- Changed files / pending changes: `apps/web/{package.json,src/{app.tsx,meeting.tsx,styles.css}}`, `apps/api/{package.json,tests/meeting-live-smoke.ts}`, `pnpm-lock.yaml` and FE evidence docs are in the T07 checkpoint.
- Last actual test command / result: real LiveKit meeting smoke passed with three Chrome participants, remote fake-device camera/audio, changing synthetic screen pixels, local controls and leave; browser overview smoke and root CI passed lint, strict typecheck, 35/35 tests and build. Visual screenshot inspected at ignored `apps/web/test-results/meeting.png`.
- Blockers / required approvals or env NAMES only: no T07 blocker. T06 still needs operator-activated real product tab capture. Live smoke requires configured LiveKit env names in ignored `.env`; no values stored in Git.
- Next eligible task / dependency / acceptance check: C07 / C01,C04,T07 verified / prospect on second browser starts a real authorized session without extension. Integration priority T06/G1 precedes it.
- Exact resume command or action: after T06/G1 attempt, implement C07 Product Studio and guest entry with consent, call session API, navigate to `/meeting` with short-lived token in router state, and verify second-device entry.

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
| 2026-12-10 | D2 | H02 persists expiring invitations and issues an expert token only to the assigned authenticated employee | Automated same-room role connectivity passed, but a real human acceptance/join and FE expert flow are missing. Do not claim a human takeover or unblock H05 until verified |
