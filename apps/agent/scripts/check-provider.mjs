const token = process.env.GOOGLE_API_KEY;
if (!token) {
  console.error("GOOGLE_API_KEY is missing.");
  process.exitCode = 1;
} else {
  const model = process.env.AI_MODEL || "gemini-3.1-flash-live-preview";
  const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}`, {
    headers: { "x-goog-api-key": token },
    signal: AbortSignal.timeout(15_000),
  });
  console.log(`Gemini Live model metadata status: ${response.status}`);
  if (!response.ok) process.exitCode = 1;
}
