import { authorizedOriginSchema, identifierSchema } from "@metamate/shared";
import { z } from "zod";

import { verifiedLogiFlowLogin } from "./login.js";

const captureConfigurationSchema = z.strictObject({
  tabId: z.number().int().positive(),
  authorizedOrigin: authorizedOriginSchema,
  sessionId: identifierSchema,
  workerId: identifierSchema,
  livekitUrl: z.url().refine((value) => value.startsWith("wss://") || value.startsWith("ws://")),
  workerToken: z.string().min(20).max(8_192),
});
export type CaptureConfiguration = z.infer<typeof captureConfigurationSchema>;

const sensitivePath = /(?:^|\/)(?:login|signin|auth|checkout|payment|billing)(?:\/|$)/i;

function safeProductTab(tab: Pick<chrome.tabs.Tab, "id" | "url">, config: CaptureConfiguration): boolean {
  if (tab.id !== config.tabId || !tab.url) return false;
  try {
    const url = new URL(tab.url);
    return url.origin === config.authorizedOrigin && !sensitivePath.test(url.pathname);
  } catch { return false; }
}

async function offscreenReady(): Promise<void> {
  const contexts = await chrome.runtime.getContexts({ contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT] });
  if (contexts.some((context) => context.documentUrl === chrome.runtime.getURL("offscreen.html"))) return;
  await chrome.offscreen.createDocument({
    url: "offscreen.html", reasons: ["USER_MEDIA"],
    justification: "Publish only the operator-selected authorized product tab to its LiveKit demo room",
  });
}

export async function stopCapture(reason: string): Promise<void> {
  const contexts = await chrome.runtime.getContexts({ contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT] });
  if (contexts.some((context) => context.documentUrl === chrome.runtime.getURL("offscreen.html"))) {
    await chrome.runtime.sendMessage({ target: "offscreen", type: "metamate:offscreen-stop" }).catch(() => undefined);
    await chrome.offscreen.closeDocument().catch(() => undefined);
  }
  await chrome.storage.session.remove("captureConfiguration");
  await chrome.storage.session.set({ captureState: { state: "disconnected", reason } });
  await chrome.action.setBadgeText({ text: "" });
}

export async function armCapture(input: CaptureConfiguration): Promise<void> {
  const config = captureConfigurationSchema.parse(input);
  await stopCapture("Reconfigured by local operator or assigned session");
  await chrome.storage.session.set({
    captureConfiguration: config,
    captureState: { state: "armed", tabId: config.tabId },
  });
}

async function startCapture(tab: chrome.tabs.Tab): Promise<void> {
  const stored = await chrome.storage.session.get("captureConfiguration");
  const parsed = captureConfigurationSchema.safeParse(stored.captureConfiguration);
  if (!parsed.success) {
    await chrome.action.setBadgeText({ text: "SETUP" });
    return;
  }
  const config = parsed.data;
  const scope = (await chrome.storage.local.get("observationScope")).observationScope as {
    authorizedOrigin?: string; sessionId?: string; workerId?: string;
  } | undefined;
  if (!safeProductTab(tab, config) || scope?.authorizedOrigin !== config.authorizedOrigin
    || scope.sessionId !== config.sessionId || scope.workerId !== config.workerId) {
    await stopCapture("Authorized product tab or worker scope changed");
    return;
  }
  if (!await verifiedLogiFlowLogin(config.tabId, config.authorizedOrigin)) {
    await stopCapture("Product login is not verified");
    return;
  }
  await offscreenReady();
  const streamId = await new Promise<string>((resolve, reject) => {
    chrome.tabCapture.getMediaStreamId({ targetTabId: config.tabId }, (id) => {
      const error = chrome.runtime.lastError;
      if (error) reject(new Error(error.message));
      else resolve(id);
    });
  });
  const response: { ok: boolean } = await chrome.runtime.sendMessage({
    target: "offscreen", type: "metamate:offscreen-start", streamId,
    livekitUrl: config.livekitUrl, workerToken: config.workerToken,
  });
  if (!response.ok) throw new Error("Offscreen publication failed");
  await chrome.storage.session.set({ captureState: { state: "published", tabId: config.tabId } });
  await chrome.action.setBadgeBackgroundColor({ color: "#187a62" });
  await chrome.action.setBadgeText({ text: "SHARE" });
}

export function installCaptureLifecycle(): void {
  chrome.action.onClicked.addListener((tab) => {
    void startCapture(tab).catch(() => {
      void stopCapture("Capture activation or publication failed").then(() => {
        void chrome.action.setBadgeBackgroundColor({ color: "#b42318" });
        void chrome.action.setBadgeText({ text: "ERR" });
      });
    });
  });
  chrome.runtime.onMessage.addListener((message: unknown, sender, sendResponse) => {
    if (sender.id !== chrome.runtime.id || !sender.url?.startsWith(chrome.runtime.getURL(""))
      || typeof message !== "object" || message === null || !("type" in message)) return false;
    if (message.type === "metamate:capture-stop") {
      void stopCapture("Stopped by local operator").then(() => { sendResponse({ ok: true }); });
      return true;
    }
    if (message.type === "metamate:capture-ended" && "target" in message && message.target === "background"
      && sender.url === chrome.runtime.getURL("offscreen.html")) {
      void stopCapture("Captured stream or room connection ended").then(() => { sendResponse({ ok: true }); });
      return true;
    }
    if (message.type !== "metamate:capture-configure" || !("configuration" in message)) return false;
    const parsed = captureConfigurationSchema.safeParse(message.configuration);
    if (!parsed.success) { sendResponse({ ok: false, code: "INVALID_CONFIGURATION" }); return false; }
    void armCapture(parsed.data).then(() => { sendResponse({ ok: true }); })
      .catch(() => { sendResponse({ ok: false, code: "INVALID_CONFIGURATION" }); });
    return true;
  });
  chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
    if (!changeInfo.url) return;
    void chrome.storage.session.get("captureConfiguration").then((stored) => {
      const parsed = captureConfigurationSchema.safeParse(stored.captureConfiguration);
      if (parsed.success && parsed.data.tabId === tabId && !safeProductTab({ id: tabId, url: changeInfo.url }, parsed.data)) {
        void stopCapture("Product tab navigated to an unauthorized or sensitive page");
      }
    });
  });
  chrome.tabs.onRemoved.addListener((tabId) => {
    void chrome.storage.session.get("captureConfiguration").then((stored) => {
      const parsed = captureConfigurationSchema.safeParse(stored.captureConfiguration);
      if (parsed.success && parsed.data.tabId === tabId) void stopCapture("Product tab closed");
    });
  });
}
