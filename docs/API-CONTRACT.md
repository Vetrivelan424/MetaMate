# MetaMate API contract baseline

All public endpoints are versioned under `/api/v1`. Health probes are `/health` and `/ready`. JSON responses use exactly one of these envelopes:

```json
{"success":true,"data":{}}
```

```json
{"success":false,"error":{"code":"VALIDATION_ERROR","message":"Safe public message","requestId":"request-id"}}
```

Runtime schemas and inferred TypeScript types are exported by `@metamate/shared`. API, agent, extension and web code must parse untrusted wire data with those schemas instead of copying interfaces. `requestId` is safe to expose; stack traces, credentials, tokens and internal database details are not.

## Authentication boundaries

- Admin and employee routes use authenticated workspace membership and server-derived roles.
- Guest demo/report routes use scoped, expiring, revocable grants.
- Worker and agent connections use separate scoped service credentials. A payload cannot select another workspace, worker or session.
- Room tokens are issued server-side for one room and participant role. Client claims never prove presence.
- Browser commands are accepted only from the authorized agent/control owner and are correlated to the reserved worker and current snapshot.

## Implemented in T01

| Method | Path | Authentication | Behavior |
|---|---|---|---|
| GET | `/health` | none | Process health response; this is not dependency readiness. |
| POST | `/api/v1/auth/login` | workspace ID, email and password body | Verifies a scrypt password hash and membership, then returns one opaque eight-hour session token. Invalid email/password/workspace combinations share one public error. |
| GET | `/api/v1/auth/me` | user or service bearer token | Returns the server-derived principal and workspace scope. |
| POST | `/api/v1/auth/logout` | user bearer token | Revokes the hashed session token. |

Only token hashes are persisted. Service-principal tokens have explicit workspace, scope and expiry records. T02 exposes worker-scoped issuance; C05 issues a separate 30-minute `agent:session:<sessionId>` credential internally and passes it in server-side LiveKit dispatch job metadata. The credential is never returned to a prospect, worker, browser page or model tool result. Dispatch failure revokes it. Cross-workspace access and missing service scopes throw `FORBIDDEN`; route modules must call those guards before resource access.

## Implemented in T02

| Method | Path | Authentication | Behavior |
|---|---|---|---|
| POST | `/api/v1/workers/pair` | admin bearer token | Accepts `{productId,authorizedOrigin}` and returns `{workerId,workspaceId,productId,authorizedOrigin,token,expiresAt}`. The one-hour `worker:connect` token is shown once, stored hashed, and the response is `Cache-Control: no-store`. Origin must be HTTPS or local HTTP without a path. |

The paired worker connects to Socket.IO with handshake `auth: {token,workerId,workspaceId}`. The credential is bound server-side to exactly that worker and workspace. C01 now requires the pairing product ID and origin to match a registered product in the admin's workspace. `WorkerGateway.assignSession` is an internal integration hook, not a public allocation endpoint; C04 must call it only after atomic persisted allocation.

## Implemented in C01

| Method | Path | Authentication | Behavior |
|---|---|---|---|
| POST | `/api/v1/products` | admin bearer | Registers `{name,authorizedOrigin}` in the caller's workspace. Origin must be HTTPS or local HTTP. |
| GET | `/api/v1/products/:id` | admin bearer | Returns only an owned product and its registered origin. |
| GET | `/api/v1/products/:id/readiness` | admin bearer | Returns measured paired/online/ready worker flags and explicit unavailable agent/capture flags; `canStart` remains false until later integrations. |
| POST | `/api/v1/demo-links` | admin bearer | Issues a 24-hour opaque guest slug for an owned product; only its hash is persisted. |
| GET | `/api/v1/demo-links/:slug` | opaque guest slug | Resolves active link metadata and truthful readiness; invalid, expired and revoked slugs return `404`. No session or media token is issued. |
| POST | `/api/v1/demo-links/:id/revoke` | admin bearer | Revokes an owned link. Cross-tenant IDs return `404`. |

Guest slugs are bearer grants; issue/resolve responses set `Cache-Control: no-store`. No actual domain ownership proof, guest session start or LiveKit availability is claimed. Register only approved sandbox origins; the extension still requires its own host permission.

## Implemented internal LiveKit service in T05

`LiveKitRoomService` is server-only; C04 exposes only its authorized guest/worker flows through the API. It creates a session-named room with a four-participant cap, mints 15-minute room-only tokens and explicitly requests the configured named agent dispatch. Prospect/expert tokens may publish microphone/camera; worker tokens may publish screen tracks; all may subscribe but not publish data or administer the room. A participant's presence is checked from LiveKit server state, not from a browser claim. A dispatch record proves the request was accepted, not that an agent joined or spoke.

## Implemented in C04

| Method | Path | Authentication | Behavior |
|---|---|---|---|
| POST | `/api/v1/sessions` | active guest demo-link slug in body | Requires explicit `consent:true` and a UUID `participantId`; atomically reserves one live-leased ready worker, persists a `preparing` session, provisions one room and dispatch request, assigns the worker socket, then returns session/room IDs and prospect token. No `live` state is claimed. A competing start returns `409`. |
| GET | `/api/v1/sessions/:id` | active guest slug as bearer token | Returns only a session bound to that exact demo link, including truthful state. |
| POST | `/api/v1/sessions/:id/token` | active guest slug in body for `role:prospect`; paired worker bearer token for `role:worker` | Issues only a token for the persisted session room and matching participant role. Worker ID and workspace must match the paired credential and session assignment. Expert issuance awaits H02 invite acceptance. |

All session/token responses set `Cache-Control: no-store`. Server startup leaves the session routes unavailable (`409`) if all four LiveKit configuration values are not supplied; no fake room is used. On room/dispatch/gateway preparation failure the session is recorded as failed and a still-leased reserved worker is released. Worker heartbeat cannot overwrite a server-held reservation with `ready` or `idle`. C04 does not assert capture readiness, agent voice or a `live` transition; these require T06/C05 and actual media evidence.

## Implemented C05 browser tool gateway; voice acceptance pending

| Method | Path | Authentication | Behavior |
|---|---|---|---|
| GET | `/api/v1/agent/sessions/:id/snapshot` | exact `agent:session:<id>` bearer | Requests a fresh sanitized snapshot from the assigned worker; returns it only for the active session and workspace. |
| POST | `/api/v1/agent/sessions/:id/commands` | same agent bearer | Accepts a typed observed `click`, `select`, `scroll` or `navigate` action. Server checks the current snapshot and safe element/option, creates a correlated worker command, and returns the verified browser result plus a new snapshot when available. Stale IDs return `409`; forbidden roles/options return `403`. |

The agent's tools expose only sanitized page text and safe controls to the approved model. They report success only when the worker's result is verified; webpage text remains untrusted. The agent uses Gemini transcription and text/tool conversation through the pinned LiveKit Google plugin, with local Kokoro-FastAPI speech output. Gemini recognition/conversation can still incur charges; there is no paid speech fallback. The previous Gemini Live microphone evidence does not verify this replacement pipeline. Natural spoken-action acceptance remains open; see `apps/agent/README.md` and C05 evidence.

## Implemented in H01

| Method | Path | Authentication | Behavior |
|---|---|---|---|
| GET | `/api/v1/employees` | admin bearer | Lists only employees in the authenticated workspace with stored expertise and presence. |
| PATCH | `/api/v1/employees/:id/presence` | admin bearer | Sets internal presence to `offline`, `available` or `busy`; cross-workspace ID returns `404`. |
| PUT | `/api/v1/employees/:id/availability` | admin bearer | Replaces persisted UTC availability windows; invalid or overlapping windows are rejected. |
| GET | `/api/v1/experts/available` | admin bearer | Requires `expertise`, `startUtc`, `endUtc`; returns only matching, present employees whose stored window covers the interval and has no overlapping confirmed booking. |
| GET | `/api/v1/calendar/slots` | admin bearer | Requires `expertise`, `fromUtc`, `toUtc`; returns up to 20 real 30-minute internal-calendar slots within a maximum seven-day query range, excluding confirmed booking conflicts. |

This is an internal persisted calendar, not Google/Microsoft availability. A newly seeded fictional employee starts `offline`; an operator must explicitly configure presence and UTC windows before the expert can be offered. H02/H05 add invitation and transactional booking workflows; current slot results are advisory until a booking is confirmed.

## H02 implementation pending live human acceptance

| Method | Path | Authentication | Behavior |
|---|---|---|---|
| POST | `/api/v1/sessions/:id/escalate` | active guest link in body | Requires `consent:true`, expertise and exact question; selects a linked employee account from persisted presence/UTC availability, and stores a five-minute invite for that session. Returns 409 if none is available. |
| GET | `/api/v1/sessions/:id/invitations` | active guest link bearer | Returns status only for invitations in that link's session; `joined` is not set by this route. |
| GET | `/api/v1/invitations` | employee bearer | Lists only invitations assigned to the authenticated employee account; expires overdue pending invites. |
| POST | `/api/v1/invitations/:id/respond` | assigned employee bearer | Accept or decline once before expiry. Acceptance issues a 15-minute expert token for the original room; decline issues no token. |
| POST | `/api/v1/invitations/:id/verify-join` | assigned employee bearer | Queries LiveKit server participant state for `expert:<invitationId>` and records `joined` only when present; a later absence reverts the visible state to `accepted`. |

The invitation is delivered by persisted polling in `/expert`, not by email/SMS. The guest meeting page requests consent and shows provider-confirmed join status. Automated API tests use a provider stand-in; `expert:live-smoke` exercises separate guest and authenticated employee Chrome processes in the original real LiveKit room. No human expert has accepted and spoken in a real call yet, so H02 remains unchecked in the execution plan.

The remaining endpoint inventory and purpose remain in `docs/MASTER-PROMPT.md` section 7 until their modules implement concrete request/response schemas. C01 does not claim session allocation, browser policy or calendar endpoints.

## C07 browser integration

The API permits browser cross-origin requests only from exact `ALLOWED_ORIGINS` entries. Allowed preflights return the requested origin with `Authorization,Content-Type` headers and `GET,POST,PATCH,PUT,OPTIONS` methods; other origins receive no access header and rejected preflights. The web app reads `VITE_API_URL` and the public `VITE_LIVEKIT_URL` at build/dev startup; neither variable may contain a service secret.

Product Studio signs in through `/auth/login`, registers a product through `/products`, pairs a worker through `/workers/pair`, checks `/products/:id/readiness`, and issues `/demo-links`. It keeps the admin token and one-hour worker pairing token in page memory only and shows the latter once for operator handoff to the extension Options page. Guest entry resolves `/demo-links/:slug`, requires explicit consent, posts `/sessions`, and joins the returned room with the scoped prospect token. A connected LiveKit client may still be in API session state `preparing` until capture/agent readiness is proven. No public `live` transition is claimed.
