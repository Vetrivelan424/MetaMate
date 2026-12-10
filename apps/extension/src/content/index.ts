import { observePage, type ObservationScope } from "./snapshot.js";

chrome.runtime.onMessage.addListener((message: unknown, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id || typeof message !== "object" || message === null || !("type" in message) || message.type !== "metamate:observe") {
    return false;
  }
  void chrome.storage.local.get("observationScope").then((stored) => {
    const scope = stored.observationScope as ObservationScope | undefined;
    if (!scope) {
      sendResponse({ ok: false, code: "UNPAIRED" });
      return;
    }
    try {
      sendResponse({ ok: true, snapshot: observePage(scope) });
    } catch (error) {
      sendResponse({ ok: false, code: error instanceof Error ? error.message : "OBSERVATION_FAILED" });
    }
  });
  return true;
});
