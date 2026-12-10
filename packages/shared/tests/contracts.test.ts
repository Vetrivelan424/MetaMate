import { describe, expect, it } from "vitest";
import { z } from "zod";

import {
  apiResponseSchema,
  apiToWorkerEventSchema,
  browserCommandSchema,
  browserResultSchema,
  canTransitionDemoSession,
  canTransitionInvitation,
  canTransitionWorker,
  pageSnapshotSchema,
  workerToApiEventSchema,
} from "../src/index.js";

const commandEnvelope = {
  sessionId: "session-1",
  workerId: "worker-1",
  commandId: "command-1",
  snapshotId: "snapshot-1",
  timeoutMs: 5_000,
};

const eventEnvelope = {
  eventId: "event-1",
  timestamp: "2026-12-10T19:00:00.000Z",
  workspaceId: "workspace-1",
};

describe("browser contracts", () => {
  it("parses action-specific commands", () => {
    const parsed = browserCommandSchema.parse({
      ...commandEnvelope,
      action: "click",
      elementId: "element-7",
      expectedOutcome: "Shipment details become visible",
    });

    expect(parsed.action).toBe("click");
  });

  it("rejects missing action fields and unknown fields", () => {
    expect(() =>
      browserCommandSchema.parse({
        ...commandEnvelope,
        action: "navigate",
      }),
    ).toThrow();

    expect(() =>
      browserCommandSchema.parse({
        ...commandEnvelope,
        action: "observe",
        arbitraryCode: "alert(1)",
      }),
    ).toThrow();
  });

  it("parses sanitized snapshots and verified results", () => {
    expect(
      pageSnapshotSchema.parse({
        snapshotId: "snapshot-2",
        sessionId: "session-1",
        productId: "product-1",
        workerId: "worker-1",
        pageUrl: "https://sandbox.example.test/shipments",
        title: "Shipments",
        sanitizedVisibleText: "Three delayed shipments",
        discoveredElements: [
          {
            id: "element-1",
            role: "button",
            label: "Delayed",
            allowedActions: ["click"],
            disabled: false,
            locatorFingerprint: "button:Delayed:1",
          },
        ],
        timestamp: "2026-12-10T19:00:00.000Z",
      }).discoveredElements,
    ).toHaveLength(1);

    const result = browserResultSchema.parse({
      sessionId: "session-1",
      workerId: "worker-1",
      commandId: "command-1",
      success: true,
      verified: true,
      currentUrl: "https://sandbox.example.test/shipments?status=delayed",
      newSnapshotId: "snapshot-2",
      evidence: {
        summary: "Delayed filter is active",
        visibleText: ["Status: Delayed"],
        elementIds: ["element-1"],
      },
      durationMs: 230,
    });

    expect(result.verified).toBe(true);
  });
});

describe("lifecycle guards", () => {
  it("allows declared transitions and idempotent repeats", () => {
    expect(canTransitionDemoSession("preparing", "live")).toBe(true);
    expect(canTransitionDemoSession("live", "live")).toBe(true);
    expect(canTransitionWorker("busy", "resetting")).toBe(true);
    expect(canTransitionInvitation("accepted", "joined")).toBe(true);
  });

  it("rejects invalid backwards or terminal transitions", () => {
    expect(canTransitionDemoSession("completed", "live")).toBe(false);
    expect(canTransitionWorker("busy", "idle")).toBe(false);
    expect(canTransitionInvitation("declined", "joined")).toBe(false);
  });
});

describe("API and socket envelopes", () => {
  it("uses the standard discriminated API response", () => {
    const responseSchema = apiResponseSchema(
      z.strictObject({ sessionId: z.string() }),
    );

    expect(
      responseSchema.parse({
        success: true,
        data: { sessionId: "session-1" },
      }),
    ).toEqual({ success: true, data: { sessionId: "session-1" } });

    expect(() =>
      responseSchema.parse({
        success: false,
        error: { code: "MADE_UP", message: "No", requestId: "request-1" },
      }),
    ).toThrow();
  });

  it("validates worker events and browser execution events", () => {
    const heartbeat = workerToApiEventSchema.parse({
      ...eventEnvelope,
      type: "worker:heartbeat",
      payload: { workerId: "worker-1", state: "ready", leaseId: "lease-1" },
    });
    expect(heartbeat.type).toBe("worker:heartbeat");

    const execute = apiToWorkerEventSchema.parse({
      ...eventEnvelope,
      sessionId: "session-1",
      type: "browser:execute",
      payload: {
        ...commandEnvelope,
        action: "observe",
      },
    });
    expect(execute.type).toBe("browser:execute");
  });

  it("rejects malformed timestamps and undeclared socket fields", () => {
    expect(() =>
      workerToApiEventSchema.parse({
        ...eventEnvelope,
        timestamp: "tomorrow",
        type: "worker:heartbeat",
        payload: { workerId: "worker-1", state: "ready" },
      }),
    ).toThrow();

    expect(() =>
      workerToApiEventSchema.parse({
        ...eventEnvelope,
        type: "worker:heartbeat",
        payload: { workerId: "worker-1", state: "ready" },
        tenantOverride: "other-workspace",
      }),
    ).toThrow();
  });
});
