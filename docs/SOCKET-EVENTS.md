# MetaMate socket event baseline

Socket payloads are validated by `@metamate/shared`. Every event carries `eventId`, an ISO UTC `timestamp`, and `workspaceId`; session-scoped events also carry `sessionId`. The server derives authorized scope from the connection and rejects mismatched envelope identifiers. Reconnection fetches authoritative REST state rather than trusting replayed client state.

## Worker to API

`worker:register`, `worker:heartbeat`, `worker:status`, `product:snapshot`, `product:capability-discovered`, `browser:result`, `media:status`.

## API to worker

`session:assigned`, `product:observe`, `product:discover`, `browser:execute`, `browser:cancel`, `worker:reset`, `session:stop`.

## API to authorized clients

`session:update`, `conversation:message`, `discovery:progress`, `browser:action-status`, `expert:invite`, `expert:invitation-status`, `expert:joined`, `expert:left`, `control:changed`, `calendar:booking-created`, `analytics:ready`.

Rooms/channels are workspace and resource scoped. Cross-tenant broadcasts, wildcard worker control and client-asserted expert presence are prohibited. Dedupe uses `eventId`; browser correlation additionally uses `commandId`, `sessionId`, and `workerId`. The command broker rejects late, duplicate and cross-session results; the extension rejects stale snapshots and unsafe actions.

## T02 implementation boundary

Worker sockets authenticate with `auth: {token,workerId,workspaceId}`. The API verifies the hashed one-hour `worker:connect` service token is bound to the exact worker and workspace. It handles `worker:register`, `worker:heartbeat`, `product:snapshot` and `browser:result`, each carrying the shared validated envelope. Acknowledgements are `{ok:true,leaseExpiresAt?}` or `{ok:false,code}`. Heartbeats extend a 20-second lease; disconnect or lease expiry marks the worker offline and rejects pending commands.

`browser:execute` is emitted only after an internal `assignSession(workspaceId,workerId,sessionId)` call. The broker validates workspace/session/worker and command ID, applies the command timeout, rejects mismatched/late/duplicate results, and does not re-emit side-effecting commands. C04 performs persisted allocation, T04 enforces local snapshot/action policy, and C05 exposes the scoped agent path below. Other listed event names may remain contracts only.

## C05 implemented snapshot and agent command path

An assigned worker sends a sanitized `product:snapshot` after assignment and after a browser result. The API also emits `product:observe` for an on-demand fresh snapshot; only the assigned worker can answer with matching workspace, session, worker, product and authorized origin. A pending observation times out after eight seconds and is rejected on disconnect. Agent HTTP requests use a separate hashed, session-scoped service credential; the model never receives that credential. `browser:execute` remains bound to the reserved worker and current snapshot. Other baseline event names may still be contracts only.
