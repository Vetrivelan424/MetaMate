import { llm } from "@livekit/agents";
import { identifierSchema } from "@metamate/shared";
import { z } from "zod";

import { AgentBrowserClient } from "./browser-client.js";

function safeFailure(): { verified: false; message: string } {
  return { verified: false, message: "The product action could not be verified. Tell the prospect and ask to retry." };
}

export function createBrowserTools(client: AgentBrowserClient) {
  return [
    llm.tool({
      name: "read_product_page",
      description: "Read the current sanitized approved product page and its observed safe controls. Call before any browser action; use only returned element IDs and snapshot ID.",
      execute: async (_args, { abortSignal }) => {
        try {
          const snapshot = await client.snapshot(abortSignal);
          return {
            snapshotId: snapshot.snapshotId,
            pageUrl: snapshot.pageUrl,
            title: snapshot.title,
            visibleText: snapshot.sanitizedVisibleText.slice(0, 8_000),
            controls: snapshot.discoveredElements.map((item) => ({
              id: item.id, label: item.label, role: item.role,
              allowedActions: item.allowedActions, safeOptions: item.safeOptions,
            })),
          };
        } catch { return safeFailure(); }
      },
    }),
    llm.tool({
      name: "click_observed_element",
      description: "Click a safe observed link or read-only filter button from the latest product snapshot. Use the exact element ID and snapshot ID. A verified result is required before saying the action succeeded.",
      parameters: z.object({
        snapshotId: identifierSchema, elementId: identifierSchema,
        expectedVisibleText: z.string().max(200).nullable()
          .describe("Exact short text copied from the observed target label or a heading you expect to be visible after the action, for example \"Reports\". Not a sentence or goal. Use null if unknown."),
      }),
      execute: async ({ snapshotId, elementId, expectedVisibleText }, { abortSignal }) => {
        try {
          const outcome = await client.execute({ action: "click", snapshotId, elementId,
            ...(expectedVisibleText ? { expectedOutcome: expectedVisibleText } : {}) }, abortSignal);
          return { verified: outcome.result.success && outcome.result.verified,
            summary: outcome.result.evidence.summary,
            visibleText: outcome.result.evidence.visibleText,
            pageUrl: outcome.result.currentUrl,
            ...(outcome.snapshot ? { nextSnapshotId: outcome.snapshot.snapshotId } : {}),
          };
        } catch { return safeFailure(); }
      },
    }),
    llm.tool({
      name: "select_observed_filter",
      description: "Select a listed safe option on an observed read-only product filter; use the exact element and snapshot IDs.",
      parameters: z.object({
        snapshotId: identifierSchema, elementId: identifierSchema, value: z.string().max(512),
        expectedVisibleText: z.string().max(200).nullable()
          .describe("Exact short text copied from the observed target label or a heading you expect to be visible after the action, for example \"Reports\". Not a sentence or goal. Use null if unknown."),
      }),
      execute: async ({ snapshotId, elementId, value, expectedVisibleText }, { abortSignal }) => {
        try {
          const outcome = await client.execute({ action: "select", snapshotId, elementId, value,
            ...(expectedVisibleText ? { expectedOutcome: expectedVisibleText } : {}) }, abortSignal);
          return { verified: outcome.result.success && outcome.result.verified,
            summary: outcome.result.evidence.summary,
            visibleText: outcome.result.evidence.visibleText,
            pageUrl: outcome.result.currentUrl };
        } catch { return safeFailure(); }
      },
    }),
    llm.tool({
      name: "scroll_product_page",
      description: "Scroll the authorized product page by a bounded distance when content is below or above the viewport.",
      parameters: z.object({
        snapshotId: identifierSchema, direction: z.enum(["up", "down"]), distancePx: z.number().int().positive().max(2_000),
      }),
      execute: async ({ snapshotId, direction, distancePx }, { abortSignal }) => {
        try {
          const outcome = await client.execute({ action: "scroll", snapshotId, direction, distancePx }, abortSignal);
          return { verified: outcome.result.success && outcome.result.verified,
            summary: outcome.result.evidence.summary,
            visibleText: outcome.result.evidence.visibleText,
            pageUrl: outcome.result.currentUrl };
        } catch { return safeFailure(); }
      },
    }),
  ];
}
