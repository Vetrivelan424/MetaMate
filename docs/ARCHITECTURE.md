# MetaMate architecture boundaries

MetaMate is a strict TypeScript pnpm monorepo. A single demo session ID identifies the API state, LiveKit room, agent, assigned worker, browser commands, evidence, expert handover, and report. Media travels through LiveKit; authenticated commands and state events travel through the API and Socket.IO. Socket.IO must never proxy screen or call media.

## Package ownership and dependency direction

| Area | Owner | Responsibility | Allowed internal dependencies |
|---|---|---|---|
| `packages/shared` | D2 | Runtime Zod schemas, inferred types, lifecycle states, API envelopes, socket events, error codes | Zod only; no app imports |
| `packages/ui` | FE | Reusable visual components and tokens | `@metamate/shared` for view contracts |
| `apps/api` | D2 | Authentication, authorization, persistence, allocation, command broker, calendar, LiveKit token/room control | `@metamate/shared` |
| `apps/agent` | D1 | Provider adapter, conversational orchestration and typed tools | `@metamate/shared`; API as the authority |
| `apps/extension` | D1/FE side panel | Authorized worker lifecycle, inspection, execution and tab media | `@metamate/shared`; API/socket gateway |
| `apps/web` | FE | Admin, prospect and expert experiences | `@metamate/shared`; API/LiveKit clients |
| `apps/demo-product` | D2 | Fictional LogiFlow sandbox with persistent synthetic data | No imports from privileged API internals |

Apps must not import source files from another app. Shared wire contracts belong in `@metamate/shared`; server-only domain models stay in `apps/api`. Authentication scope, workspace, worker and session identity are derived server-side and cannot be overridden by request or model input.

## Control and evidence flow

1. The API atomically assigns one authorized worker and dispatches one agent for a session.
2. The agent requests a typed command through the authenticated API gateway.
3. The API validates session, worker, control owner, snapshot freshness, origin and action policy before emitting `browser:execute`.
4. The extension executes one bounded action on the assigned authorized tab, captures a fresh sanitized snapshot, and returns `browser:result`.
5. The API correlates and persists the result. The agent may narrate success only when `success` and `verified` are true.
6. LiveKit independently carries prospect, agent, expert and designated-tab media in the same room.

F02 defines wire shapes, not authorization or browser policy implementation. Those controls are acceptance requirements of T01–T06 and later integration gates.
