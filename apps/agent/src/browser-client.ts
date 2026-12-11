import { agentBrowserActionSchema, browserResultSchema, pageSnapshotSchema,
  type AgentBrowserAction, type BrowserResult, type PageSnapshot } from "@metamate/shared";
import { z } from "zod";

const responseSchema = z.object({ success: z.literal(true), data: z.unknown() });

export class AgentBrowserClient {
  private readonly sessionId: string;
  constructor(private readonly apiUrl: string, sessionId: string, private readonly agentToken: string) {
    this.sessionId = z.uuid().parse(sessionId);
    if (!agentToken || agentToken.length < 20) throw new Error("Agent session token missing");
  }

  private async request(path: string, method: "GET" | "POST", body?: unknown,
    signal?: AbortSignal): Promise<unknown> {
    const response = await fetch(`${this.apiUrl}/api/v1/agent/sessions/${this.sessionId}/${path}`, {
      method,
      headers: { authorization: `Bearer ${this.agentToken}`, ...(body ? { "content-type": "application/json" } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(20_000)]) : AbortSignal.timeout(20_000),
    });
    if (!response.ok) throw new Error(`Agent browser gateway unavailable (${String(response.status)})`);
    const parsed = responseSchema.parse(await response.json());
    return parsed.data;
  }

  async snapshot(signal?: AbortSignal): Promise<PageSnapshot> {
    return pageSnapshotSchema.parse(await this.request("snapshot", "GET", undefined, signal));
  }

  async execute(action: AgentBrowserAction, signal?: AbortSignal): Promise<{
    result: BrowserResult; snapshot?: PageSnapshot;
  }> {
    const data = await this.request("commands", "POST", agentBrowserActionSchema.parse(action), signal);
    const parsed = z.strictObject({ result: browserResultSchema, snapshot: pageSnapshotSchema.optional() }).parse(data);
    return { result: parsed.result, ...(parsed.snapshot ? { snapshot: parsed.snapshot } : {}) };
  }
}
