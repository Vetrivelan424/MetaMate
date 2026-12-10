import type { BrowserCommand, BrowserErrorCode, PageSnapshot } from "@metamate/shared";

import { findObservedElement, type ObservationScope } from "./snapshot.js";

export class BrowserPolicyError extends Error {
  constructor(public readonly code: BrowserErrorCode) {
    super(code);
    this.name = "BrowserPolicyError";
  }
}

const dangerousPath = /(?:^|\/)(?:delete|remove|logout|signout|purchase|checkout|pay|admin)(?:\/|$)/i;

function safeUrl(value: string, scope: ObservationScope): URL {
  const url = new URL(value, location.href);
  if (url.origin !== scope.authorizedOrigin || !["http:", "https:"].includes(url.protocol)) {
    throw new BrowserPolicyError("NAVIGATION_BLOCKED");
  }
  if (dangerousPath.test(url.pathname)) throw new BrowserPolicyError("FORBIDDEN_ACTION");
  return url;
}

function sameDocumentEvidence(snapshot: PageSnapshot, command: BrowserCommand, scope: ObservationScope): void {
  if (location.origin !== scope.authorizedOrigin) throw new BrowserPolicyError("UNAUTHORIZED_ORIGIN");
  if (command.sessionId !== scope.sessionId || command.workerId !== scope.workerId) {
    throw new BrowserPolicyError("CROSS_SESSION");
  }
  if (command.snapshotId !== snapshot.snapshotId) throw new BrowserPolicyError("STALE_SNAPSHOT");
  if (`${location.origin}${location.pathname}` !== snapshot.pageUrl) {
    throw new BrowserPolicyError("STALE_SNAPSHOT");
  }
}

function getElement(snapshot: PageSnapshot, elementId: string) {
  const element = findObservedElement(snapshot, elementId);
  if (!element) throw new BrowserPolicyError("ELEMENT_NOT_FOUND");
  return element;
}

function safeGetFormUrl(button: HTMLButtonElement, scope: ObservationScope): URL {
  const form = button.form;
  if (!form || form.method.toLowerCase() !== "get") throw new BrowserPolicyError("FORBIDDEN_ACTION");
  for (const control of form.elements) {
    if (control instanceof HTMLInputElement && control.type !== "submit") {
      throw new BrowserPolicyError("FORBIDDEN_ACTION");
    }
    if (control instanceof HTMLSelectElement && control.disabled) throw new BrowserPolicyError("FORBIDDEN_ACTION");
  }
  const target = safeUrl(form.action, scope);
  const fields = new FormData(form);
  for (const [name, value] of fields) {
    if (typeof value !== "string") throw new BrowserPolicyError("FORBIDDEN_ACTION");
    target.searchParams.set(name, value);
  }
  return target;
}

export type ActionResolution =
  | { kind: "navigate"; url: string; summary: string }
  | { kind: "applied"; summary: string; verified: boolean };

export function resolveAction(command: BrowserCommand, scope: ObservationScope, snapshot: PageSnapshot): ActionResolution {
  sameDocumentEvidence(snapshot, command, scope);
  switch (command.action) {
    case "observe":
      return { kind: "applied", summary: "Observed the current page", verified: true };
    case "navigate": {
      const target = safeUrl(command.url, scope);
      const observed = snapshot.discoveredElements.some((element) => {
        if (!element.allowedActions.includes("click")) return false;
        const node = findObservedElement(snapshot, element.id);
        return node instanceof HTMLAnchorElement && node.href === target.href;
      });
      if (!observed) throw new BrowserPolicyError("NAVIGATION_BLOCKED");
      return { kind: "navigate", url: target.href, summary: "Navigated to an observed link" };
    }
    case "click": {
      const element = getElement(snapshot, command.elementId);
      if (element instanceof HTMLAnchorElement) {
        if (!snapshot.discoveredElements.find((item) => item.id === command.elementId)?.allowedActions.includes("click")) {
          throw new BrowserPolicyError("FORBIDDEN_ACTION");
        }
        const target = safeUrl(element.href, scope);
        return { kind: "navigate", url: target.href, summary: `Opened ${element.textContent?.trim() ?? "link"}`.slice(0, 200) };
      }
      if (element instanceof HTMLButtonElement && !element.disabled) {
        const target = safeGetFormUrl(element, scope);
        return { kind: "navigate", url: target.href, summary: "Applied a read-only GET filter" };
      }
      throw new BrowserPolicyError("FORBIDDEN_ACTION");
    }
    case "select": {
      const element = getElement(snapshot, command.elementId);
      if (!(element instanceof HTMLSelectElement) || element.disabled || element.form?.method.toLowerCase() !== "get") {
        throw new BrowserPolicyError("FORBIDDEN_ACTION");
      }
      const option = [...element.options].find((item) => item.value === command.value && !item.disabled);
      if (!option) throw new BrowserPolicyError("FORBIDDEN_ACTION");
      element.value = command.value;
      element.dispatchEvent(new Event("change", { bubbles: true }));
      return { kind: "applied", summary: "Selected an approved filter option", verified: element.value === command.value };
    }
    case "scroll": {
      const target = command.elementId ? getElement(snapshot, command.elementId) : undefined;
      const before = target ? target.scrollTop : window.scrollY;
      const distance = command.direction === "down" ? command.distancePx : -command.distancePx;
      if (target) target.scrollBy(0, distance);
      else window.scrollBy(0, distance);
      const after = target ? target.scrollTop : window.scrollY;
      return { kind: "applied", summary: "Scrolled the authorized page", verified: before !== after };
    }
    case "type":
      throw new BrowserPolicyError("FORBIDDEN_ACTION");
  }
}
