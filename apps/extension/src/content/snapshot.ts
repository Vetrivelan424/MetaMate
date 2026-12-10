import { pageSnapshotSchema, type DiscoveredElement, type PageSnapshot } from "@metamate/shared";

export interface ObservationScope {
  authorizedOrigin: string;
  sessionId: string;
  productId: string;
  workerId: string;
}

const selectors = "h1,h2,h3,nav a,main a,button,label,th,select,[role='status']";
const sensitiveSelector = "input[type='password'],input[type='hidden'],input[autocomplete='current-password'],input[autocomplete='new-password'],[data-sensitive],[aria-hidden='true']";
const sensitivePattern = /(?:bearer\s+[a-z0-9._~+/-]+|(?:api[_ -]?key|secret|password|token)\s*[:=]\s*\S+|[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})/gi;

function cleanText(value: string): string {
  return value.replace(sensitivePattern, "[redacted]").replace(/\s+/g, " ").trim().slice(0, 512);
}

function visible(element: HTMLElement): boolean {
  if (element.closest(sensitiveSelector)) return false;
  const style = getComputedStyle(element);
  return style.display !== "none" && style.visibility !== "hidden" && element.getClientRects().length > 0;
}

function fingerprint(element: HTMLElement): string {
  const parts: string[] = [];
  let current: HTMLElement | null = element;
  while (current && current !== document.body && parts.length < 12) {
    const tag = current.tagName.toLowerCase();
    let ordinal = 1;
    let previous = current.previousElementSibling;
    while (previous) {
      if (previous.tagName === current.tagName) ordinal += 1;
      previous = previous.previousElementSibling;
    }
    parts.unshift(`${tag}:nth-of-type(${String(ordinal)})`);
    current = current.parentElement;
  }
  return `${location.pathname}|${parts.join(">")}`.slice(0, 512);
}

function stableId(value: string): string {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `el-${(hash >>> 0).toString(36)}`;
}

function labelFor(element: HTMLElement): string {
  if (element instanceof HTMLSelectElement) {
    const label = element.labels[0];
    const labelText = label ? [...label.childNodes].filter((node) => node.nodeType === Node.TEXT_NODE)
      .map((node) => node.textContent ?? "").join(" ") : "";
    return cleanText(labelText.length > 0 ? labelText : (element.getAttribute("aria-label") ?? "Select"));
  }
  return cleanText(element.getAttribute("aria-label") ?? element.textContent ?? "");
}

function toElement(element: HTMLElement): DiscoveredElement | undefined {
  if (!visible(element)) return undefined;
  const label = labelFor(element);
  if (!label) return undefined;
  const locatorFingerprint = fingerprint(element);
  const disabled = (element instanceof HTMLButtonElement || element instanceof HTMLSelectElement)
    ? element.disabled : false;
  const allowedActions: DiscoveredElement["allowedActions"] = [];
  if (element instanceof HTMLAnchorElement && new URL(element.href).origin === location.origin) {
    allowedActions.push("click");
  }
  if (element instanceof HTMLSelectElement && !disabled) allowedActions.push("select");
  const safeOptions = element instanceof HTMLSelectElement
    ? [...element.options].filter((option) => !option.disabled).map((option) => cleanText(option.textContent ?? "")).filter(Boolean).slice(0, 100)
    : undefined;
  return {
    id: stableId(locatorFingerprint),
    role: element.tagName.toLowerCase(),
    label,
    ...(element instanceof HTMLInputElement ? { type: element.type } : {}),
    allowedActions,
    ...(safeOptions ? { safeOptions } : {}),
    disabled,
    locatorFingerprint,
  };
}

export function observePage(scope: ObservationScope): PageSnapshot {
  if (location.origin !== scope.authorizedOrigin) throw new Error("UNAUTHORIZED_ORIGIN");
  const discoveredElements: DiscoveredElement[] = [];
  const text: string[] = [];
  const ids = new Set<string>();
  for (const node of document.querySelectorAll<HTMLElement>(selectors)) {
    if (discoveredElements.length >= 1_000) break;
    const element = toElement(node);
    if (!element || ids.has(element.id)) continue;
    ids.add(element.id);
    discoveredElements.push(element);
    if (text.length < 100 && !text.includes(element.label)) text.push(element.label);
  }
  return pageSnapshotSchema.parse({
    snapshotId: crypto.randomUUID(),
    sessionId: scope.sessionId,
    productId: scope.productId,
    workerId: scope.workerId,
    pageUrl: `${location.origin}${location.pathname}`,
    title: cleanText(document.title),
    sanitizedVisibleText: text.join("\n").slice(0, 20_000),
    discoveredElements,
    timestamp: new Date().toISOString(),
  });
}

export function findObservedElement(snapshot: PageSnapshot, elementId: string): HTMLElement | undefined {
  const expected = snapshot.discoveredElements.find((element) => element.id === elementId);
  if (!expected) return undefined;
  for (const node of document.querySelectorAll<HTMLElement>(selectors)) {
    const current = toElement(node);
    if (current?.id === expected.id && current.locatorFingerprint === expected.locatorFingerprint
      && current.label === expected.label && current.disabled === expected.disabled) return node;
  }
  return undefined;
}
