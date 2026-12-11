function requiredElement(selector: string): Element {
  const element = document.querySelector(selector);
  if (!element) throw new Error(`Worker setup element is missing: ${selector}`);
  return element;
}

const form = requiredElement("#setup-form") as HTMLFormElement;
const tabInput = requiredElement("#tab") as HTMLSelectElement;
const status = requiredElement("#status") as HTMLDivElement;
const stopButton = requiredElement("#stop") as HTMLButtonElement;

function input(id: string): string {
  const element = document.querySelector<HTMLInputElement>(`#${id}`);
  if (!element) throw new Error(`Missing setup field: ${id}`);
  return element.value.trim();
}

async function showState(): Promise<void> {
  const stored = await chrome.storage.session.get("captureState");
  const state = stored.captureState as { state?: string; reason?: string } | undefined;
  status.textContent = state?.state === "published" ? "Sharing the selected product tab."
    : state?.state === "armed" ? "Armed. Switch to the selected tab and click the MetaMate toolbar icon."
      : state?.reason ? `Capture stopped: ${state.reason}` : "Capture is stopped.";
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

form.addEventListener("submit", (event) => {
  event.preventDefault();
  void (async () => {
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
    await chrome.storage.local.set({ observationScope: { authorizedOrigin, sessionId, productId, workerId } });
    const token = document.querySelector<HTMLInputElement>("#token");
    if (token) token.value = "";
    await showState();
  })().catch((error: unknown) => { status.textContent = error instanceof Error ? error.message : "Unable to arm capture"; });
});

stopButton.addEventListener("click", () => {
  void chrome.runtime.sendMessage({ type: "metamate:capture-stop" }).then(() => showState())
    .catch(() => { status.textContent = "Unable to stop capture. Close the product tab and retry."; });
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === "session" && "captureState" in changes) void showState();
});
void loadTabs().catch(() => { status.textContent = "Unable to list product tabs."; });
