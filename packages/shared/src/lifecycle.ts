import { z } from "zod";

export const demoSessionStateSchema = z.enum([
  "created",
  "waiting_for_worker",
  "preparing",
  "live",
  "completing",
  "completed",
  "failed",
  "cancelled",
]);

export const workerStateSchema = z.enum([
  "offline",
  "idle",
  "reserved",
  "authenticating",
  "ready",
  "busy",
  "resetting",
  "error",
]);

export const discoveryStateSchema = z.enum([
  "pending",
  "discovering",
  "partially_ready",
  "ready",
  "failed",
]);

export const invitationStateSchema = z.enum([
  "requested",
  "assigned",
  "invited",
  "accepted",
  "joined",
  "declined",
  "expired",
  "unavailable",
  "completed",
]);

export type DemoSessionState = z.infer<typeof demoSessionStateSchema>;
export type WorkerState = z.infer<typeof workerStateSchema>;
export type DiscoveryState = z.infer<typeof discoveryStateSchema>;
export type InvitationState = z.infer<typeof invitationStateSchema>;

export const demoSessionTransitions = {
  created: ["waiting_for_worker", "cancelled", "failed"],
  waiting_for_worker: ["preparing", "cancelled", "failed"],
  preparing: ["live", "cancelled", "failed"],
  live: ["completing", "cancelled", "failed"],
  completing: ["completed", "failed"],
  completed: [],
  failed: [],
  cancelled: [],
} as const satisfies Readonly<Record<DemoSessionState, readonly DemoSessionState[]>>;

export const workerTransitions = {
  offline: ["idle", "error"],
  idle: ["reserved", "offline", "error"],
  reserved: ["authenticating", "idle", "error"],
  authenticating: ["ready", "error"],
  ready: ["busy", "resetting", "error"],
  busy: ["resetting", "error"],
  resetting: ["idle", "error"],
  error: ["resetting", "offline"],
} as const satisfies Readonly<Record<WorkerState, readonly WorkerState[]>>;

export const discoveryTransitions = {
  pending: ["discovering", "failed"],
  discovering: ["partially_ready", "ready", "failed"],
  partially_ready: ["discovering", "ready", "failed"],
  ready: ["discovering", "failed"],
  failed: ["discovering"],
} as const satisfies Readonly<Record<DiscoveryState, readonly DiscoveryState[]>>;

export const invitationTransitions = {
  requested: ["assigned", "unavailable"],
  assigned: ["invited", "unavailable"],
  invited: ["accepted", "declined", "expired"],
  accepted: ["joined", "declined", "expired"],
  joined: ["completed"],
  declined: [],
  expired: [],
  unavailable: [],
  completed: [],
} as const satisfies Readonly<Record<InvitationState, readonly InvitationState[]>>;

const canTransition = <TState extends string>(
  transitions: Readonly<Record<TState, readonly TState[]>>,
  from: TState,
  to: TState,
): boolean => from === to || transitions[from].includes(to);

export const canTransitionDemoSession = (
  from: DemoSessionState,
  to: DemoSessionState,
): boolean => canTransition(demoSessionTransitions, from, to);

export const canTransitionWorker = (from: WorkerState, to: WorkerState): boolean =>
  canTransition(workerTransitions, from, to);

export const canTransitionDiscovery = (
  from: DiscoveryState,
  to: DiscoveryState,
): boolean => canTransition(discoveryTransitions, from, to);

export const canTransitionInvitation = (
  from: InvitationState,
  to: InvitationState,
): boolean => canTransition(invitationTransitions, from, to);
