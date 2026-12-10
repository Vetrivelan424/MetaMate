import { randomUUID } from "node:crypto";

import { TrackSource } from "@livekit/protocol";
import { TokenVerifier } from "livekit-server-sdk";
import { describe, expect, it } from "vitest";

import { LiveKitRoomService, loadLiveKitConfig } from "../src/modules/livekit/room-service.js";
import type { LiveKitGateway } from "../src/modules/livekit/room-service.js";

const config = {
  LIVEKIT_URL: "wss://livekit.example.test",
  LIVEKIT_API_KEY: "test-api-key",
  LIVEKIT_API_SECRET: "test-api-secret-with-enough-length",
  LIVEKIT_AGENT_NAME: "metamate-test-agent",
};

const gateway = () => {
  const roomCalls: { name: string; emptyTimeout: number; maxParticipants: number }[] = [];
  const dispatchCalls: { roomName: string; agentName: string; metadata: string }[] = [];
  const client: LiveKitGateway = {
    room: {
      createRoom: (options) => {
        roomCalls.push(options);
        return Promise.resolve({ name: options.name });
      },
      deleteRoom: () => Promise.resolve(),
      listParticipants: () => Promise.resolve([{ identity: "prospect:connected" }]),
    },
    agentDispatch: {
      listDispatch: () => Promise.resolve([]),
      createDispatch: (roomName, agentName, options) => {
        dispatchCalls.push({ roomName, agentName, metadata: options.metadata });
        return Promise.resolve({ id: "dispatch-test" });
      },
    },
  };
  return { client, roomCalls, dispatchCalls };
};

describe("T05 LiveKit room and token service", () => {
  it("requires TLS and all server-only configuration names", () => {
    expect(loadLiveKitConfig(config)).toEqual(config);
    expect(() => loadLiveKitConfig({ ...config, LIVEKIT_URL: "http://localhost:7880" })).toThrow();
    expect(() => loadLiveKitConfig({ ...config, LIVEKIT_API_SECRET: "" })).toThrow();
  });

  it("creates one named room, dispatches explicitly, and checks actual participant query", async () => {
    const fake = gateway();
    const service = new LiveKitRoomService(config, fake.client);
    const sessionId = randomUUID();
    const roomName = await service.createRoom(sessionId);
    expect(roomName).toBe(`metamate-${sessionId}`);
    expect(fake.roomCalls).toEqual([{ name: roomName, emptyTimeout: 600, maxParticipants: 4 }]);
    expect(await service.dispatchAgent(roomName, sessionId)).toBe("dispatch-test");
    expect(fake.dispatchCalls).toEqual([{
      roomName, agentName: config.LIVEKIT_AGENT_NAME, metadata: JSON.stringify({ sessionId }),
    }]);
    expect(await service.participantPresent(roomName, "prospect:connected")).toBe(true);
    expect(await service.participantPresent(roomName, "expert:absent")).toBe(false);
    await expect(service.dispatchAgent(roomName, randomUUID())).rejects.toThrow("Session room mismatch");
  });

  it("mints short-lived room-only role tokens with restricted publish sources", async () => {
    const service = new LiveKitRoomService(config, gateway().client);
    const roomName = `metamate-${randomUUID()}`;
    const verifier = new TokenVerifier(config.LIVEKIT_API_KEY, config.LIVEKIT_API_SECRET);
    for (const role of ["prospect", "expert", "worker"] as const) {
      const id = randomUUID();
      const token = await service.participantToken(roomName, role, id);
      const claims = await verifier.verify(token);
      expect(claims.sub).toBe(`${role}:${id}`);
      expect(claims.video).toMatchObject({
        roomJoin: true, room: roomName, canSubscribe: true, canPublishData: false,
        canPublishSources: role === "worker"
          ? ["screen_share", "screen_share_audio"] : ["microphone", "camera"],
      });
      expect(claims.video?.roomAdmin).toBeUndefined();
      expect((claims.exp ?? 0) - Math.floor(Date.now() / 1000)).toBeLessThanOrEqual(900);
    }
    expect(TrackSource.SCREEN_SHARE).toBeDefined();
    await expect(service.participantToken("other-room", "prospect", randomUUID())).rejects.toThrow();
  });
});
