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

The endpoint inventory and purpose remain in `docs/MASTER-PROMPT.md` section 7 until modules implement and document concrete request/response schemas. F02 establishes the common envelope, lifecycle, browser and realtime contracts; it does not claim endpoint implementation.
