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

Only token hashes are persisted. Service-principal tokens have explicit workspace, scope and expiry records and are issued through the internal authentication service until T02/C04 expose their owning pairing/dispatch flows. Cross-workspace access and missing service scopes throw `FORBIDDEN`; route modules must call those guards before resource access.

The remaining endpoint inventory and purpose remain in `docs/MASTER-PROMPT.md` section 7 until their modules implement concrete request/response schemas. F02 established common envelopes; T01 does not claim worker, session, product, LiveKit or calendar endpoints.
