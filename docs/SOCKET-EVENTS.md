# MetaMate socket event baseline

Socket payloads are validated by `@metamate/shared`. Every event carries `eventId`, an ISO UTC `timestamp`, and `workspaceId`; session-scoped events also carry `sessionId`. The server derives authorized scope from the connection and rejects mismatched envelope identifiers. Reconnection fetches authoritative REST state rather than trusting replayed client state.

## Worker to API

`worker:register`, `worker:heartbeat`, `worker:status`, `product:snapshot`, `product:capability-discovered`, `browser:result`, `media:status`.

## API to worker

`session:assigned`, `product:discover`, `browser:execute`, `browser:cancel`, `worker:reset`, `session:stop`.

## API to authorized clients

`session:update`, `conversation:message`, `discovery:progress`, `browser:action-status`, `expert:invite`, `expert:invitation-status`, `expert:joined`, `expert:left`, `control:changed`, `calendar:booking-created`, `analytics:ready`.

Rooms/channels must be workspace and resource scoped. Cross-tenant broadcasts, wildcard worker control and client-asserted expert presence are prohibited. Dedupe uses `eventId`; browser correlation additionally uses `commandId`, `sessionId`, and `workerId`. Late, duplicate, stale-snapshot and cross-session results must be rejected by the command broker when T02/T04 implement it.
