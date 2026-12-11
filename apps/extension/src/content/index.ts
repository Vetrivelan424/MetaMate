import { browserCommandSchema, type PageSnapshot } from "@metamate/shared";

import { BrowserPolicyError, resolveAction } from "./policy.js";
import { verifiedLogiFlowPage } from "./login.js";
import { observePage, type ObservationScope } from "./snapshot.js";

let currentSnapshot: PageSnapshot | undefined;

chrome.runtime.onMessage.addListener((message: unknown, sender, sendResponse) => {
  if (sender.id === chrome.runtime.id && typeof message === "object" && message !== null && "type" in message
    && message.type === "metamate:verify-login") {
    sendResponse({ ok: true, authenticated: verifiedLogiFlowPage() });
    return false;
  }
  if (sender.id !== chrome.runtime.id || typeof message !== "object" || message === null || !("type" in message)
    || (message.type !== "metamate:observe" && message.type !== "metamate:resolve-command")) {
    return false;
  }
  void chrome.storage.local.get("observationScope").then((stored) => {
    const scope = stored.observationScope as ObservationScope | undefined;
    if (!scope) {
      sendResponse({ ok: false, code: "UNPAIRED" });
      return;
    }
    try {
      if (message.type === "metamate:observe") {
        currentSnapshot = observePage(scope);
        sendResponse({ ok: true, snapshot: currentSnapshot });
      } else {
        const parsed = browserCommandSchema.safeParse("command" in message ? message.command : undefined);
        if (!parsed.success || !currentSnapshot) {
          sendResponse({ ok: false, code: currentSnapshot ? "FORBIDDEN_ACTION" : "STALE_SNAPSHOT" });
          return;
        }
        sendResponse({ ok: true, resolution: resolveAction(parsed.data, scope, currentSnapshot) });
      }
    } catch (error) {
      sendResponse({ ok: false, code: error instanceof BrowserPolicyError ? error.code : error instanceof Error ? error.message : "OBSERVATION_FAILED" });
    }
  });
  return true;
});
