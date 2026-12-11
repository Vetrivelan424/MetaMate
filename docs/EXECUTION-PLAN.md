# MetaMate — resumable execution plan

All boxes start unchecked because the repository has not been inspected. This is a target schedule in relative hours, not a report of completed work. Reconcile against actual implementation when starting. Deadline: 11 Dec 2026, 18:30 IST. Protect rehearsal time; shorten optional work as necessary.

## How to use this checklist
- Work by dependency and owner, not simply by line number. P0 takes precedence; P1 only after a viable core; P2/P3 never block release.
- Status vocabulary: `TODO`, `IN_PROGRESS`, `IMPLEMENTED_UNVERIFIED`, `BLOCKED`, `OPERATOR_ASSISTED`, `VERIFIED`, `DEFERRED`. `[x]` means acceptance passed with evidence (operator-assisted results must be explicitly labeled; only check if that task explicitly allows it). `[ ]` is everything else.
- Before each task: update HANDOVER.md. After each: run acceptance check, add evidence to TEST-RESULTS.md, update status, check only verified items, record exact next task and checkpoint. Continue next eligible task automatically. Keep work isolated by owner.
- If blocked, record reason/next action and continue independent tasks. If deadline threatens, defer P2/P3 first. No fake completion.

## Phase 0 — shared foundation (H0–1)
- [x] F01 | D2 | P0 | deps: none | Inspect existing repo; create/reconcile workspace, lockfile, shared configs, env example and gitignore. **Accept:** dependency install and baseline checks run; failures documented. `VERIFIED` (F01-20261210-01).
- [x] F02 | D2 | P0 | deps: F01 | Define shared Zod schemas, API/socket contracts, lifecycle states and module boundaries. **Accept:** all modules import contracts and schema tests pass. `VERIFIED` (F02-20261210-01; `@metamate/shared` is the only implemented module so far).
- [x] F03 | D2 | P0 | deps: F01 | Set root scripts, CI, private branches/PR workflow; document startup. **Accept:** CI or local equivalent executes. `VERIFIED` locally (F03-20261210-01); hosted settings remain unverified without a remote.
- [x] F04 | D1 | P0 | deps: F01 | Scaffold MV3 extension and agent; verify approved provider credentials and SDK support. **Accept:** extension builds/loads, agent starter boots or exact credential blocker logged. `VERIFIED` (F04-20261211-01); live voice and browser tools remain C05/T03/T04.
- [x] F05 | FE | P0 | deps: F01 | Scaffold React/Vite, design tokens, routes and reusable components. **Accept:** production build and first screen render. `VERIFIED` (F05-20261211-01); Product Studio is visibly a placeholder until C07.

## Phase 1 — prove risky integrations (H1–3)
- [x] T01 | D2 | P0 | deps: F02 | SQLite migrations, seeded fictional workspace/employee, auth and service token scopes. **Accept:** migration/auth tests including tenant rejection. `VERIFIED` (T01-20261210-01).
- [x] T02 | D2 | P0 | deps: T01 | Worker pairing, authenticated socket, heartbeat, command correlation. **Accept:** valid round trip and unauthorized/wrong worker rejected. `VERIFIED` (T02-20261211-01).
- [x] T03 | D1 | P0 | deps: F04,F02 | Authorized content script, sanitized DOM snapshots, stable element IDs. **Accept:** inspect actual supported page; secret fields excluded. `VERIFIED` (T03-20261211-01); currently tested on the approved local LogiFlow sandbox.
- [x] T04 | D1 | P0 | deps: T02,T03 | Execute read-only click/scroll/select/navigate, verify fresh state, reject stale/unsafe commands. **Accept:** actual navigation result and policy tests. `VERIFIED` (T04-20261211-01); API worker transport remains for G1.
- [x] T05 | D2 | P0 | deps: T01 | LiveKit create room, scoped tokens and explicit agent dispatch proof. **Accept:** real room and participant connect with correct restrictions. `VERIFIED` (T05-20261211-01); real LiveKit room, dispatch record, Chrome participant connection and server-side presence. Agent joining/media remain C05/T06, not claimed here.
- [x] T06 | D1 | P0 | deps: F04,T05 | Test required user-activated product tab capture and actual media publication; offscreen lifecycle. **Accept:** remote participant sees live designated tab across navigation; document permitted operator assistance or fallback. `VERIFIED` (T06-20261211-live); local operator clicked the toolbar action, a real LiveKit worker screen track appeared in the remote viewer, and visible LogiFlow Shipments changed to Reports after same-origin navigation. This is operator-assisted; unattended activation remains unproven.
- [x] T07 | FE | P0 | deps: F05,T05 | Real LiveKit meeting UI, mic/camera controls, screen track and connection states. **Accept:** actual remote audio/video and screen render. `VERIFIED` (T07-20261211-01); real-provider Chrome smoke rendered remote camera/audio and a changing screen track from a synthetic canvas source. Real tab capture remains T06.
- [ ] G1 | ALL | P0 | deps: T02,T04,T05,T06,T07 | First integration gate. **Accept:** live media plus actual browser command round-trip on integration machine. If capture blocked, test labeled manual tab-share fallback immediately. `IMPLEMENTED_UNVERIFIED` (G1-20261211-transport); authenticated API-to-extension command returned fresh verified LogiFlow evidence. The combined live run armed capture but timed out waiting for a new local toolbar click; no simultaneous command/media evidence yet.

## Phase 2 — first complete AI demonstration (H3–6)
- [x] C01 | D2 | P0 | deps: T01 | Register product/domain, readiness, demo link and guest authorization. **Accept:** authorized product link resolves; revoked/invalid link denied. `VERIFIED` (C01-20261211-01); readiness truthfully remains unavailable until worker, agent and capture integration.
- [x] C02 | D2 | P0 | deps: T01 | Existing approved sandbox or functional LogiFlow with real auth, persistent synthetic shipments and filters. **Accept:** login, navigation and filter manually verified. `VERIFIED` (C02-20261211-01; real local Chrome against functional sandbox, SQLite persistence test).
- [x] C03 | D1 | P0 | deps: C02,T04 | Secure login adapter/operator entry, auth verification, capture stopped during sensitive entry. **Accept:** actual login succeeds; credentials absent from media/log/snapshot; mark operator assistance if used. `VERIFIED` (C03-20261211-01); the operator signs in directly on the approved local LogiFlow tab, the extension verifies signed-in page structure without reading credentials, and capture disarms on the same-origin login page. The live T06 media run began after login; this adapter is LogiFlow-specific.
- [x] C04 | D2 | P0 | deps: C01,T02,T05 | Atomic worker allocation, session lifecycle, readiness and scoped room/worker/agent tokens. **Accept:** one worker assigned; concurrent allocation denied. `VERIFIED` (C04-20261211-01); preparing state and truthful capture/agent readiness remain until C05/T06 evidence.
- [ ] C05 | D1 | P0 | deps: T05,T04,C04 | LiveKit voice agent with typed browser tools and result verification. **Accept:** natural spoken request triggers actual action and correct spoken result. `IMPLEMENTED_UNVERIFIED` (C05-20261211-synthetic): with local Kokoro running and Gemini streaming restored, two consecutive real-room runs passed: a generated speech request ("Please show me the shipment reports.") was transcribed by Gemini, the agent read the page, clicked the observed Reports control with `verified:true`, the real LogiFlow tab reached `/reports`, and Kokoro played out a reply citing the visible Reports options. Fixed agent tool schemas rejecting the extension's `el-…` element IDs and an ambiguous expected-outcome parameter. A generated fixture is not a natural human request; run `pnpm --filter @metamate/api run c05:human-voice` with a person speaking and listening before checking.
- [ ] C06 | D1 | P0 | deps: C05 | Interruptions, goal change, cancellation, uncertain response, safe action policy. **Accept:** real changed request stops stale actions and replans.
- [x] C07 | FE | P0 | deps: C01,C04,T07 | Product Studio + prospect entry, consent, session status, publish/copy link. **Accept:** prospect on second browser/device starts live session without extension. `VERIFIED` (C07-20261211-01); Studio registered/paired/published via real API, clipboard matched the issued link, and an extensionless Chrome used that exact link to consent, start a real `preparing` session and join its LiveKit room. Screen activation and AI voice remain separate gates.
- [ ] G2 | ALL | P0 | deps: C03,C04,C05,C06,C07,G1 | First live AI demo. **Accept:** actual login, live call, actual screen, unscripted voice request, verified navigation/result. Record evidence and limitations.

## Phase 3 — Human Bridge and cleanup (H6–9)
- [x] H01 | D2 | P0 | deps: T01 | Employee expertise, actual persisted availability/presence and UTC calendar slots. **Accept:** correct available expert selected; conflict tests. `VERIFIED` (H01-20261211-01); internal calendar only, seed expert offline until configured.
- [ ] H02 | D2 | P0 | deps: H01,C04 | Escalation with consent, owner assignment, expiring invitation, accept/decline, same-room token. **Accept:** scoped invite and verified actual participant presence. `IMPLEMENTED_UNVERIFIED` (H02-20261211-code, H02-20261211-ui); separate authenticated employee Chrome accepted a guest invitation and joined the original real LiveKit room; guest saw provider-confirmed presence. This was automated. Authorized human employee acceptance remains unverified; keep unchecked.
- [ ] H03 | D1 | P0 | deps: C05,H02 | Agent expert tools, Context Passport, consent, narration/action pause and resume. **Accept:** complex request escalates without hallucination; AI stops during human control and resumes.
- [ ] H04 | FE | P0 | deps: H02 | Expert workspace, real notification, Context Passport, accept/join/takeover/release. **Accept:** third device joins original room. `IMPLEMENTED_UNVERIFIED` (H02-20261211-ui): in-app invitation inbox, accept/decline, and same-room join passed an automated separate-browser smoke; human join and Context Passport/takeover/release remain unverified.
- [ ] H05 | D2 | P0 | deps: H01,H02 | Unavailable/decline/expiry path, real follow-up slots, confirmed booking and owner. **Accept:** no false availability; conflict rejected; booking persisted.
- [ ] H06 | D1+D2 | P0 | deps: C04,C05 | End/cancel cleanup, stop media/actions, reset/logout worker, release or quarantine. **Accept:** worker reuse safe, duplicate completion safe.
- [ ] H07 | FE | P0 | deps: H05,H06 | Show unavailable expert, follow-up booking, end call and status. **Accept:** user sees real booking/completion.
- [ ] G3 | ALL | P0 | deps: G2,H02,H03,H04,H05,H06,H07 | Complete core gate. **Accept:** same-call human handover and resume, plus unavailable fallback and actual cleanup.

## Phase 4 — trophy features and business evidence (H9–11)
- [ ] P01 | D1 | P1 | deps: T03,T04,G2 | Progressive automatic Product DNA from URL after auth; safe bounded discovery and caching. **Accept:** discover unseen authorized pages without manual scripts, record actual elapsed time.
- [ ] P02 | D1 | P1 | deps: P01,C06 | Demo GPS graph search and evidence-based outcomes. **Accept:** dynamic safe route and replan on unfamiliar request, no private hardcoded routes.
- [ ] P03 | D2 | P1 | deps: G3 | Persist consented questions, events, results, intervention timestamps; deterministic metrics. **Accept:** compare report counts with actual session event records.
- [ ] P04 | D2 | P1 | deps: P03 | Company analytics and customer Proof of Value; AI summary grounded in event evidence. **Accept:** real report includes questions, clarification evidence, human join, outcomes and follow-up; missing values labeled.
- [ ] P05 | FE | P1 | deps: P04 | Analytics and Proof of Value UI, print/share if easy. **Accept:** actual completed session report displayed, no random values.
- [ ] P06 | FE | P1 | deps: P01 | Actual discovery progress/capability UI and evidence display. **Accept:** reflects real state, not timers.
- [ ] G4 | ALL | P1 | deps: P01,P03,P04,P05 | Trophy gate. **Accept:** automatic discovery and real post-call analytics demonstrated; disclose unsupported cases.

## Phase 5 — optional commercial scope (only if G3 stable and time remains)
- [ ] O01 | FE+D1 | P2 | deps: C05,P01 | Free extension side panel, private voice/text exploration and upgrade CTA. **Accept:** own authorized tab interaction; no remote personal-browser control.
- [ ] O02 | D2+FE | P2 | deps: T01,C01 | Company registration, trial entitlements and onboarding. **Accept:** actual workspace creation and permission enforcement.
- [ ] O03 | FE | P2 | deps: C07 | Landing page, install instructions and embeddable launcher. **Accept:** real links, no fake store listing.
- [ ] O04 | D2+FE | P2 | deps: H05,C04 | Future AI-only/AI+expert booking, admin calendar, usage/history. **Accept:** persisted booking, scheduled activation limitation labeled.
- [ ] O05 | ALL | P2 | deps: G4 | Second authorized sandbox demonstration. **Accept:** same discovery/execution engine works without product-specific demo scripts.

## Phase 6 — integration and release (H11–15; feature freeze at H11)
- [ ] R01 | D2 | P0 | deps: G3 | Merge compatible code, lock deps, validate routes/events, migrations and startup scripts. **Accept:** clean install/build and pnpm start:demo boots actual services.
- [ ] R02 | ALL | P0 | deps: R01 | Security checks: tenant/role, secrets, domain/commands, consent, token scopes, login media, worker isolation. **Accept:** negative tests plus manual checks recorded; review and fix critical issues.
- [ ] R03 | ALL | P0 | deps: R01 | Failure scenarios: worker disconnect, AI quota, capture stopped, permission denied, stale commands, expert unavailable, report failure. **Accept:** truthful recovery states; no fake success.
- [ ] R04 | D2 | P0 | deps: R01 | HTTPS entry and deployment runbook; dedicated browser profile, operator activation, local DB; budget/approved quota check. **Accept:** external prospect/expert devices connect; no secrets/public internal ports.
- [ ] R05 | ALL | P0 | deps: R01 | Lint/typecheck/test/build; smoke tests; record actual failures/skips. **Accept:** required checks pass, documented exclusions approved.
- [ ] R06 | ALL | P0 | deps: R02,R04,R05 | End-to-end jury rehearsal, target three consecutive successful runs; record each. **Accept:** actual core live journey passes three consecutive times, otherwise record count and unresolved risk.
- [ ] R07 | D2+FE | P0 | deps: R01 | README, API/architecture, runbook, disclosure, dependency list, limitations, test evidence and presentation. **Accept:** docs match real implementation and no unverified claims.
- [ ] R08 | D2 | P0 | deps: R02,R04,R05,R06,R07 | Tested release tag and source submission. **Accept:** commit verified, release startup repeatable, actual submission confirmed by team.

## Post-hackathon production roadmap (P3 — do not block demo)
- [ ] L01 | Managed isolated browser pool with unattended server-side media and reset/recovery; load and isolation tests.
- [ ] L02 | PostgreSQL migration, backup/restore, durable scheduling and operational monitoring.
- [ ] L03 | Approved real payment integration, entitlement reconciliation, invoices/cancellation.
- [ ] L04 | External calendar/CRM, SSO, privacy/retention review and enterprise administration.
- [ ] L05 | Chrome Web Store review, cross-browser host adapters, production penetration and resilience testing.

## Release decision
P0 checklist must be verified to claim complete core. If not, state which items are missing/operator-assisted and show only working functionality. Trophy and commercial claims require separate evidence. No automated score/winning probability.
