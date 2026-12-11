import { TrackSource } from "@livekit/protocol";
import { AccessToken, LiveKitAPI } from "livekit-server-sdk";
import { z } from "zod";

const configSchema = z.object({
  LIVEKIT_URL: z.url().refine((value) => /^(wss|https):\/\//.test(value), "TLS LiveKit URL required"),
  LIVEKIT_API_KEY: z.string().min(1),
  LIVEKIT_API_SECRET: z.string().min(1),
  LIVEKIT_AGENT_NAME: z.string().min(1),
});

export type LiveKitConfig = z.infer<typeof configSchema>;
export const loadLiveKitConfig = (environment: NodeJS.ProcessEnv): LiveKitConfig =>
  configSchema.parse(environment);

export interface LiveKitGateway {
  room: {
    createRoom(options: { name: string; emptyTimeout: number; maxParticipants: number }): Promise<{ name: string }>;
    deleteRoom(roomName: string): Promise<void>;
    listParticipants(roomName: string): Promise<{ identity: string }[]>;
  };
  agentDispatch: {
    createDispatch(roomName: string, agentName: string, options: { metadata: string }): Promise<{ id: string }>;
    listDispatch(roomName: string): Promise<{ id: string; agentName: string }[]>;
  };
}

export type ParticipantRole = "prospect" | "expert" | "worker";

export class LiveKitRoomService {
  private readonly gateway: LiveKitGateway;

  constructor(private readonly config: LiveKitConfig, gateway?: LiveKitGateway) {
    this.gateway = gateway ?? new LiveKitAPI({
      host: config.LIVEKIT_URL,
      apiKey: config.LIVEKIT_API_KEY,
      secret: config.LIVEKIT_API_SECRET,
      requestTimeout: 10,
    });
  }

  async createRoom(sessionId: string): Promise<string> {
    const name = `metamate-${z.uuid().parse(sessionId)}`;
    const room = await this.gateway.room.createRoom({ name, emptyTimeout: 10 * 60, maxParticipants: 4 });
    if (room.name !== name) throw new Error("LiveKit room name mismatch");
    return name;
  }

  async deleteRoom(roomName: string): Promise<void> {
    await this.gateway.room.deleteRoom(roomName);
  }

  async participantToken(roomName: string, role: ParticipantRole, participantId: string): Promise<string> {
    const room = z.string().regex(/^metamate-[0-9a-f-]{36}$/).parse(roomName);
    const identity = `${role}:${z.uuid().parse(participantId)}`;
    const token = new AccessToken(this.config.LIVEKIT_API_KEY, this.config.LIVEKIT_API_SECRET, {
      identity,
      ttl: 15 * 60,
      metadata: JSON.stringify({ role }),
    });
    token.addGrant({
      roomJoin: true,
      room,
      canPublish: true,
      canPublishSources: role === "worker"
        ? [TrackSource.SCREEN_SHARE, TrackSource.SCREEN_SHARE_AUDIO]
        : [TrackSource.MICROPHONE, TrackSource.CAMERA],
      canSubscribe: true,
      canPublishData: false,
    });
    return token.toJwt();
  }

  async dispatchAgent(roomName: string, sessionId: string, agentToken?: string): Promise<string> {
    const room = z.string().regex(/^metamate-[0-9a-f-]{36}$/).parse(roomName);
    if (room !== `metamate-${z.uuid().parse(sessionId)}`) throw new Error("Session room mismatch");
    const existing = await this.gateway.agentDispatch.listDispatch(room);
    if (existing.some((dispatch) => dispatch.agentName === this.config.LIVEKIT_AGENT_NAME)) {
      throw new Error("Agent already dispatched for room");
    }
    const dispatch = await this.gateway.agentDispatch.createDispatch(room, this.config.LIVEKIT_AGENT_NAME, {
      metadata: JSON.stringify({ sessionId, ...(agentToken ? { agentToken } : {}) }),
    });
    if (!dispatch.id) throw new Error("LiveKit did not acknowledge agent dispatch");
    return dispatch.id;
  }

  async participantPresent(roomName: string, identity: string): Promise<boolean> {
    const participants = await this.gateway.room.listParticipants(roomName);
    return participants.some((participant) => participant.identity === identity);
  }
}
