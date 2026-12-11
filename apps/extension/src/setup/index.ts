function requiredElement(selector: string): Element {
  const element = document.querySelector(selector);
  if (!element) throw new Error(`Worker setup element is missing: ${selector}`);
  return element;
}

const form = requiredElement("#setup-form") as HTMLFormElement;
const gatewayForm = requiredElement("#gateway-form") as HTMLFormElement;
const tabInput = requiredElement("#tab") as HTMLSelectElement;
const status = requiredElement("#status") as HTMLDivElement;
const gatewayStatus = requiredElement("#gateway-status") as HTMLDivElement;
const stopButton = requiredElement("#stop") as HTMLButtonElement;
const disconnectButton = requiredElement("#disconnect") as HTMLButtonElement;
const verifyButton = requiredElement("#verify-login") as HTMLButtonElement;
const loginStatus = requiredElement("#login-status") as HTMLDivElement;

function input(id: string): string {
  const element = document.querySelector<HTMLInputElement>(`#${id}`);
  if (!element) throw new Error(`Missing setup field: ${id}`);
  return element.value.trim();
}

async function showState(): Promise<void> {
  const stored = await chrome.storage.session.get(["captureState", "gatewayState"]);
  const state = stored.captureState as { state?: string; reason?: string } | undefined;
  status.textContent = state?.state === "published" ? "Sharing the selected product tab."
    : state?.state === "armed" ? "Armed. Switch to the selected tab and click the MetaMate toolbar icon."
      : state?.reason ? `Capture stopped: ${state.reason}` : "Capture is stopped.";
  gatewayStatus.textContent = typeof stored.gatewayState === "string" ? stored.gatewayState : "Worker disconnected.";
}

async function loadTabs(): Promise<void> {
  const tabs = await chrome.tabs.query({});
  const allowed = tabs.filter((tab) => {
    if (!tab.id || !tab.url) return false;
    try {
      const url = new URL(tab.url);
      return url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname);
    } catch { return false; }
  });
  for (const tab of allowed) {
    const option = document.createElement("option");
    option.value = String(tab.id);
    option.textContent = `${tab.title ?? "Product tab"} — ${new URL(tab.url ?? "").origin}`;
    tabInput.appendChild(option);
  }
  await showState();
}

async function verifyLogin(): Promise<boolean> {
  const tabId = Number(tabInput.value);
  if (!Number.isSafeInteger(tabId) || tabId <= 0) throw new Error("Choose a product tab first.");
  const tab = await chrome.tabs.get(tabId);
  if (!tab.url) throw new Error("Selected product tab is unavailable.");
  const response: { ok: boolean; authenticated: boolean } = await chrome.runtime.sendMessage({
    type: "metamate:login-verify", tabId, authorizedOrigin: new URL(tab.url).origin,
  });
  loginStatus.textContent = response.ok && response.authenticated
    ? "Signed-in LogiFlow page verified. Product credentials were not read."
    : "Login not verified. Sign in directly on the selected LogiFlow tab, then retry.";
  return response.ok && response.authenticated;
}

verifyButton.addEventListener("click", () => {
  void verifyLogin().catch((error: unknown) => {
    loginStatus.textContent = error instanceof Error ? error.message : "Unable to verify product login.";
  });
});

form.addEventListener("submit", (event) => {
  event.preventDefault();
  void (async () => {
    if (!await verifyLogin()) throw new Error("Product login must be verified before capture.");
    const tabId = Number(tabInput.value);
    const tab = await chrome.tabs.get(tabId);
    if (!tab.url) throw new Error("Selected product tab is unavailable");
    const authorizedOrigin = new URL(tab.url).origin;
    const sessionId = input("session");
    const productId = input("product");
    const workerId = input("worker");
    const livekitUrl = input("livekit");
    const workerToken = input("token");
    const response: { ok: boolean; code?: string } = await chrome.runtime.sendMessage({
      type: "metamate:capture-configure",
      configuration: { tabId, authorizedOrigin, sessionId, workerId, livekitUrl, workerToken },
    });
    if (!response.ok) throw new Error(response.code ?? "Unable to arm capture");
    await chrome.storage.local.set({ observationScope: { tabId, authorizedOrigin, sessionId, productId, workerId } });
    const token = document.querySelector<HTMLInputElement>("#token");
    if (token) token.value = "";
    await showState();
  })().catch((error: unknown) => { status.textContent = error instanceof Error ? error.message : "Unable to arm capture"; });
});

gatewayForm.addEventListener("submit", (event) => {
  event.preventDefault();
  void (async () => {
    if (!await verifyLogin()) throw new Error("Product login must be verified before connecting.");
    const tabId = Number(tabInput.value);
    const tab = await chrome.tabs.get(tabId);
    if (!tab.url) throw new Error("Selected product tab is unavailable");
    const apiUrl = input("api-url");
    const origin = new URL(apiUrl).origin;
    if (!await chrome.permissions.contains({ origins: [`${origin}/*`] })) {
      if (!await chrome.permissions.request({ origins: [`${origin}/*`] })) throw new Error("API origin permission declined");
    }
    const response: { ok: boolean; code?: string } = await chrome.runtime.sendMessage({
      type: "metamate:gateway-configure", configuration: {
        apiUrl, authorizedOrigin: new URL(tab.url).origin, tabId,
        workspaceId: input("workspace"), productId: input("product"), workerId: input("worker"),
        token: input("pair-token"), livekitUrl: input("livekit"),
      },
    });
    if (!response.ok) throw new Error(response.code ?? "Unable to connect worker");
    const pairToken = document.querySelector<HTMLInputElement>("#pair-token");
    if (pairToken) pairToken.value = "";
    await showState();
  })().catch((error: unknown) => {
    gatewayStatus.textContent = error instanceof Error ? error.message : "Unable to connect worker";
  });
});

disconnectButton.addEventListener("click", () => {
  void chrome.runtime.sendMessage({ type: "metamate:gateway-stop" }).then(() => showState())
    .catch(() => { gatewayStatus.textContent = "Unable to disconnect worker."; });
});

stopButton.addEventListener("click", () => {
  void chrome.runtime.sendMessage({ type: "metamate:capture-stop" }).then(() => showState())
    .catch(() => { status.textContent = "Unable to stop capture. Close the product tab and retry."; });
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === "session" && ("captureState" in changes || "gatewayState" in changes)) void showState();
});
void loadTabs().catch(() => { status.textContent = "Unable to list product tabs."; });
