import {
  browserCommandSchema,
  browserResultSchema,
  type BrowserCommand,
  type BrowserErrorCode,
  type BrowserResult,
  type PageSnapshot,
} from "@metamate/shared";

import { installCaptureLifecycle } from "./capture.js";
import { installWorkerGateway } from "./gateway.js";
import { installLoginVerification } from "./login.js";

interface ObservationScope {
  tabId: number;
  authorizedOrigin: string;
  sessionId: string;
  productId: string;
  workerId: string;
}

interface ContentResponse {
  ok: boolean;
  code?: BrowserErrorCode;
  snapshot?: PageSnapshot;
  resolution?: { kind: "navigate" | "applied"; url?: string; summary: string; verified?: boolean };
}

function sanitizedUrl(value: string): string {
  const url = new URL(value);
  return url.origin === "null" ? url.href : `${url.origin}${url.pathname}`;
}

async function observe(tabId: number, deadline: number): Promise<PageSnapshot> {
  while (Date.now() < deadline) {
    try {
      const response: ContentResponse = await chrome.tabs.sendMessage(tabId, { type: "metamate:observe" });
      if (response.ok && response.snapshot) return response.snapshot;
      if (response.code === "UNAUTHORIZED_ORIGIN") throw new Error(response.code);
    } catch (error) {
      if (error instanceof Error && error.message === "UNAUTHORIZED_ORIGIN") throw error;
    }
    await new Promise((resolve) => { setTimeout(resolve, 100); });
  }
  throw new Error("TIMEOUT");
}

async function awaitNavigation(tabId: number, expectedUrl: string, deadline: number): Promise<void> {
  while (Date.now() < deadline) {
    const tab = await chrome.tabs.get(tabId);
    if (tab.status === "complete" && tab.url === expectedUrl) return;
    await new Promise((resolve) => { setTimeout(resolve, 100); });
  }
  throw new Error("TIMEOUT");
}

function result(command: BrowserCommand, currentUrl: string, started: number, input: {
  success: boolean; verified: boolean; summary: string; snapshot?: PageSnapshot; errorCode?: BrowserErrorCode;
}): BrowserResult {
  return browserResultSchema.parse({
    sessionId: command.sessionId,
    workerId: command.workerId,
    commandId: command.commandId,
    success: input.success,
    verified: input.verified,
    currentUrl,
    ...(input.snapshot ? { newSnapshotId: input.snapshot.snapshotId } : {}),
    evidence: {
      summary: input.summary.slice(0, 2_000),
      visibleText: input.snapshot?.sanitizedVisibleText.split("\n").slice(0, 20) ?? [],
      elementIds: input.snapshot?.discoveredElements.map((element) => element.id).slice(0, 100) ?? [],
    },
    ...(input.errorCode ? { errorCode: input.errorCode } : {}),
    durationMs: Math.min(Date.now() - started, 120_000),
  });
}

export async function executeBrowserCommand(command: BrowserCommand): Promise<BrowserResult> {
  const started = Date.now();
  const deadline = started + command.timeoutMs;
  const stored = await chrome.storage.local.get("observationScope");
  const scope = stored.observationScope as ObservationScope | undefined;
  const tab = scope?.tabId ? await chrome.tabs.get(scope.tabId).catch(() => undefined) : undefined;
  const currentUrl = tab?.url ?? "about:blank";
  if (!scope || !tab?.id || !tab.url || new URL(tab.url).origin !== scope.authorizedOrigin) {
    return result(command, sanitizedUrl(currentUrl), started, {
      success: false, verified: false, summary: "Authorized product tab is unavailable", errorCode: "UNAUTHORIZED_ORIGIN",
    });
  }
  if (command.sessionId !== scope.sessionId || command.workerId !== scope.workerId) {
    return result(command, sanitizedUrl(currentUrl), started, {
      success: false, verified: false, summary: "Command scope does not match worker session", errorCode: "CROSS_SESSION",
    });
  }
  try {
    const resolved: ContentResponse = await chrome.tabs.sendMessage(tab.id, { type: "metamate:resolve-command", command });
    if (!resolved.ok || !resolved.resolution) {
      return result(command, sanitizedUrl(tab.url), started, {
        success: false, verified: false, summary: "Browser action rejected by local policy",
        errorCode: resolved.code ?? "FORBIDDEN_ACTION",
      });
    }
    const action = resolved.resolution;
    if (action.kind === "navigate") {
      if (!action.url || new URL(action.url).origin !== scope.authorizedOrigin) throw new Error("NAVIGATION_BLOCKED");
      await chrome.tabs.update(tab.id, { url: action.url });
      await awaitNavigation(tab.id, action.url, deadline);
    }
    const snapshot = await observe(tab.id, deadline);
    const outcomeVerified = !command.expectedOutcome || snapshot.sanitizedVisibleText.toLowerCase()
      .includes(command.expectedOutcome.toLowerCase());
    const verified = (action.verified ?? true) && outcomeVerified;
    return result(command, snapshot.pageUrl, started, {
      success: true, verified,
      summary: verified ? action.summary : "Action completed, but expected outcome was not verified",
      snapshot,
      ...(!verified ? { errorCode: "VERIFICATION_FAILED" as const } : {}),
    });
  } catch (error) {
    const code: BrowserErrorCode = error instanceof Error && error.message === "TIMEOUT"
      ? "TIMEOUT" : "VERIFICATION_FAILED";
    const latest = await chrome.tabs.get(tab.id).catch(() => tab);
    return result(command, sanitizedUrl(latest.url ?? tab.url), started, {
      success: false, verified: false, summary: "Browser action could not be verified", errorCode: code,
    });
  }
}

chrome.runtime.onInstalled.addListener(() => {
  void chrome.storage.local.set({ workerState: "unpaired" });
});

installCaptureLifecycle();
installWorkerGateway(executeBrowserCommand);
installLoginVerification();

chrome.runtime.onMessage.addListener((message: unknown, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id || typeof message !== "object" || message === null || !("type" in message)
    || message.type !== "metamate:execute") return false;
  const parsed = browserCommandSchema.safeParse("command" in message ? message.command : undefined);
  if (!parsed.success) {
    sendResponse({ ok: false, code: "FORBIDDEN_ACTION" });
    return false;
  }
  void executeBrowserCommand(parsed.data).then((browserResult) => {
    sendResponse({ ok: true, result: browserResult });
  }).catch(() => {
    sendResponse({ ok: false, code: "VERIFICATION_FAILED" });
  });
  return true;
});
