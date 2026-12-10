const token = process.env.AI_API_KEY;
if (!token) {
  console.error("AI_API_KEY is missing.");
  process.exitCode = 1;
} else {
  const response = await fetch("https://api.openai.com/v1/models/gpt-realtime-2.1", {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(15_000),
  });
  console.log(`OpenAI realtime model metadata status: ${response.status}`);
  if (!response.ok) process.exitCode = 1;
}
