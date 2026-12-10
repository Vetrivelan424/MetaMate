import { fileURLToPath } from "node:url";

import { ServerOptions, cli, defineAgent, voice } from "@livekit/agents";
import * as openai from "@livekit/agents-plugin-openai";

import { loadAgentConfig } from "./config.js";

const config = loadAgentConfig();
process.env.OPENAI_API_KEY = config.AI_API_KEY;

export default defineAgent({
  entry: async (context) => {
    const session = new voice.AgentSession({
      llm: new openai.realtime.RealtimeModel({ model: config.AI_VOICE_MODEL, voice: "marin" }),
    });
    await session.start({
      agent: voice.Agent.create({
        instructions: "You are MetaMate. Ask for the prospect's goal. Keep replies brief. Browser tools are not available yet; do not claim to have seen or changed the product. Escalate unsupported, pricing, and commitment questions to a human when that workflow is available.",
      }),
      room: context.room,
    });
    await context.connect();
    await session.generateReply({ instructions: "Introduce yourself briefly and ask what outcome the prospect wants to see." });
  },
});

cli.runApp(new ServerOptions({
  agent: fileURLToPath(import.meta.url),
  agentName: config.LIVEKIT_AGENT_NAME,
}));
