import { authorizedOriginSchema } from "@metamate/shared";

const sensitivePath = /(?:^|\/)(?:login|signin|auth|checkout|payment|billing)(?:\/|$)/i;

export async function verifiedLogiFlowLogin(tabId: number, authorizedOrigin: string): Promise<boolean> {
  const tab = await chrome.tabs.get(tabId).catch(() => undefined);
  if (!tab?.url) return false;
  try {
    const url = new URL(tab.url);
    if (url.origin !== authorizedOrigin || sensitivePath.test(url.pathname)) return false;
    const response: { ok?: boolean; authenticated?: boolean } = await chrome.tabs.sendMessage(tabId,
      { type: "metamate:verify-login" });
    return response.ok === true && response.authenticated === true;
  } catch { return false; }
}

export function installLoginVerification(): void {
  chrome.runtime.onMessage.addListener((message: unknown, sender, sendResponse) => {
    if (sender.id !== chrome.runtime.id || sender.url !== chrome.runtime.getURL("setup.html") ||
      typeof message !== "object" || message === null || !("type" in message) ||
      message.type !== "metamate:login-verify" || !("tabId" in message) ||
      !("authorizedOrigin" in message)) return false;
    const origin = authorizedOriginSchema.safeParse(message.authorizedOrigin);
    if (typeof message.tabId !== "number" || !Number.isSafeInteger(message.tabId) ||
      message.tabId <= 0 || !origin.success) {
      sendResponse({ ok: false, authenticated: false });
      return false;
    }
    void verifiedLogiFlowLogin(message.tabId, origin.data)
      .then((authenticated) => { sendResponse({ ok: true, authenticated }); });
    return true;
  });
}
