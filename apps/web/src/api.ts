import { apiErrorResponseSchema, apiSuccessSchema } from "@metamate/shared";
import { z } from "zod";

export const apiUrl = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, "")
  ?? "http://localhost:3001";
export const livekitUrl = (import.meta.env.VITE_LIVEKIT_URL as string | undefined) ?? "";

export async function apiRequest<T>(
  path: string, schema: z.ZodType<T>, options: { method?: string; body?: unknown; token?: string } = {},
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${apiUrl}${path}`, {
      method: options.method ?? "GET",
      headers: {
        ...(options.body === undefined ? {} : { "content-type": "application/json" }),
        ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
      },
      ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
      cache: "no-store",
    });
  } catch {
    throw new Error(`Unable to reach the MetaMate API at ${apiUrl}. Start the demo services and try again.`);
  }
  const body: unknown = await response.json();
  if (!response.ok) {
    const failure = apiErrorResponseSchema.safeParse(body);
    throw new Error(failure.success ? failure.data.error.message : "The API request failed.");
  }
  const success = apiSuccessSchema(z.unknown()).safeParse(body);
  if (!success.success) throw new Error("The API returned an unexpected response.");
  return schema.parse((body as { data: unknown }).data);
}
