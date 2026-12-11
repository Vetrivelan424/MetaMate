import { describe, expect, it } from "vitest";
import type { z } from "zod";

import { AgentBrowserClient } from "../src/browser-client.js";
import { createBrowserTools } from "../src/browser-tools.js";

// Regression for C05: the extension emits stable hashed element IDs such as `el-10nx22q`,
// which the shared contract's identifierSchema accepts. The agent tools previously required UUIDs.
const tools = createBrowserTools(new AgentBrowserClient("http://127.0.0.1:3001",
  "00000000-0000-4000-8000-000000000001", "agent-token-placeholder-value"));

function parameters(name: string): z.ZodType {
  const tool = tools.find((item) => (item as { name?: string }).name === name) as { parameters?: z.ZodType } | undefined;
  if (!tool?.parameters) throw new Error(`Tool ${name} has no parameter schema`);
  return tool.parameters;
}

describe("agent browser tool parameters", () => {
  const snapshotId = "83389197-c815-424f-98db-011f184f25c0";

  it("accepts the extension's stable element ID format", () => {
    expect(parameters("click_observed_element").safeParse({
      snapshotId, elementId: "el-10nx22q", expectedVisibleText: "Reports",
    }).success).toBe(true);
    expect(parameters("select_observed_filter").safeParse({
      snapshotId, elementId: "el-1a2b3c", value: "delayed", expectedVisibleText: null,
    }).success).toBe(true);
    expect(parameters("scroll_product_page").safeParse({
      snapshotId, direction: "down", distancePx: 400,
    }).success).toBe(true);
  });

  it("asks for short visible text rather than a goal sentence", () => {
    expect(parameters("click_observed_element").safeParse({
      snapshotId, elementId: "el-10nx22q", expectedVisibleText: "x".repeat(201),
    }).success).toBe(false);
  });

  it("rejects identifiers outside the shared contract", () => {
    for (const elementId of ["", "../reports", "el 1", "<script>"]) {
      expect(parameters("click_observed_element").safeParse({
        snapshotId, elementId, expectedVisibleText: null,
      }).success).toBe(false);
    }
  });
});
