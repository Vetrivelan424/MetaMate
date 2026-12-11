import { Camera, CameraOff, Mic, MicOff, PhoneOff, Volume2 } from "lucide-react";
import { Room, RoomEvent, Track, type RemoteTrack } from "livekit-client";
import { useEffect, useRef, useState } from "react";

import { GuestHandover } from "./guest-handover.js";

export interface MeetingConnection {
  url: string;
  token: string;
  sessionId: string;
  sessionState?: "preparing" | "live";
  guestSlug?: string;
}

interface VisibleTrack {
  key: string;
  identity: string;
  source: Track.Source;
  track: RemoteTrack;
}

function participantLabel(identity: string): string {
  if (identity.startsWith("expert:")) return "Product expert";
  if (identity.startsWith("agent:")) return "AI guide";
  if (identity.startsWith("worker:")) return "Product operator";
  return "Participant";
}

function subscribedTracks(room: Room): VisibleTrack[] {
  return Array.from(room.remoteParticipants.values()).flatMap((participant) =>
    Array.from(participant.trackPublications.values()).flatMap((publication) => {
      if (!publication.track) return [];
      return [{
        key: `${participant.identity}:${publication.trackSid}`,
        identity: participant.identity,
        source: publication.source,
        track: publication.track,
      }];
    }),
  );
}

function MediaElement({ track, label }: { track: RemoteTrack; label: string }) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const media = track.attach();
    media.setAttribute("aria-label", label);
    if (media instanceof HTMLVideoElement) {
      media.playsInline = true;
      media.autoplay = true;
    }
    host.current?.appendChild(media);
    return () => { track.detach(media); media.remove(); };
  }, [track, label]);
  return <div className="meeting-media" ref={host} />;
}

export function LiveMeeting({ connection, onLeave }: {
  connection: MeetingConnection; onLeave: () => void;
}) {
  const [room, setRoom] = useState<Room>();
  const [status, setStatus] = useState("Connecting to the live room…");
  const [tracks, setTracks] = useState<VisibleTrack[]>([]);
  const [micEnabled, setMicEnabled] = useState(false);
  const [cameraEnabled, setCameraEnabled] = useState(false);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [controlError, setControlError] = useState("");
  const [agentPresent, setAgentPresent] = useState(false);
  const [agentUnavailable, setAgentUnavailable] = useState(false);

  useEffect(() => {
    const nextRoom = new Room({ adaptiveStream: true, dynacast: true });
    let closed = false;
    setRoom(undefined);
    setAgentPresent(false);
    setAgentUnavailable(false);
    const refresh = () => {
      if (!closed) {
        setTracks(subscribedTracks(nextRoom));
        setAudioBlocked(!nextRoom.canPlaybackAudio);
        setAgentPresent(Array.from(nextRoom.remoteParticipants.values()).some((participant) => participant.isAgent));
      }
    };
    nextRoom.on(RoomEvent.TrackSubscribed, refresh);
    nextRoom.on(RoomEvent.ParticipantConnected, refresh);
    nextRoom.on(RoomEvent.DataReceived, (payload, participant, _kind, topic) => {
      if (closed || !participant?.isAgent || topic !== "metamate.agent-status") return;
      const state = new TextDecoder().decode(payload);
      if (state === "unavailable" || state === "ready") setAgentUnavailable(state === "unavailable");
    });
    nextRoom.on(RoomEvent.TrackUnsubscribed, refresh);
    nextRoom.on(RoomEvent.ParticipantDisconnected, refresh);
    nextRoom.on(RoomEvent.AudioPlaybackStatusChanged, refresh);
    nextRoom.on(RoomEvent.Reconnecting, () => { if (!closed) setStatus("Reconnecting…"); });
    nextRoom.on(RoomEvent.Reconnected, () => { if (!closed) { setStatus("Connected"); refresh(); } });
    nextRoom.on(RoomEvent.Disconnected, () => { if (!closed) { setStatus("Disconnected"); setTracks([]); setRoom(undefined); setMicEnabled(false); setCameraEnabled(false); } });
    void nextRoom.connect(connection.url, connection.token).then(() => {
      if (closed) { void nextRoom.disconnect(); return; }
      setRoom(nextRoom);
      setStatus("Connected");
      refresh();
    }).catch(() => {
      if (!closed) setStatus("Unable to connect. Check the invitation or room availability.");
    });
    return () => { closed = true; void nextRoom.disconnect(); };
  }, [connection.url, connection.token]);

  const screen = tracks.find((item) => item.source === Track.Source.ScreenShare && item.track.kind === Track.Kind.Video);
  const cameraTracks = tracks.filter((item) => item.source === Track.Source.Camera && item.track.kind === Track.Kind.Video);
  const audioTracks = tracks.filter((item) => item.track.kind === Track.Kind.Audio);

  async function toggleMic(): Promise<void> {
    if (!room) return;
    setControlError("");
    try {
      // This user gesture also unlocks remote speech in browsers that block autoplay.
      await room.startAudio();
      await room.localParticipant.setMicrophoneEnabled(!micEnabled);
      setMicEnabled(room.localParticipant.isMicrophoneEnabled);
    } catch { setControlError("Microphone access was denied or unavailable."); }
  }

  async function toggleCamera(): Promise<void> {
    if (!room) return;
    setControlError("");
    try {
      await room.localParticipant.setCameraEnabled(!cameraEnabled);
      setCameraEnabled(room.localParticipant.isCameraEnabled);
    } catch { setControlError("Camera access was denied or unavailable."); }
  }

  async function enableAudio(): Promise<void> {
    if (!room) return;
    try { await room.startAudio(); setAudioBlocked(!room.canPlaybackAudio); }
    catch { setControlError("Audio playback is unavailable in this browser."); }
  }

  return <section className="meeting" aria-label="Live demo meeting">
    <div className="meeting-heading"><div><span className="meeting-kicker">LIVE DEMO</span><h1>In the room</h1><p>Watch the product as it changes. Ask your guide to show the outcome you need.</p>{connection.sessionState === "preparing" && !screen && <p className="meeting-preparing">Session preparing: the operator may need to activate the product screen.</p>}<p role="status">{room ? agentPresent ? micEnabled ? "AI guide joined. Ask what you would like to see." : "AI guide joined. Turn on your microphone to speak to it." : "Waiting for the AI guide to join. Screen sharing can continue while it connects." : "Connecting your call…"}</p></div><span className={`meeting-status ${status === "Connected" ? "meeting-status--connected" : ""}`} role="status">{status}</span></div>
    <div className="meeting-controls"><button type="button" disabled={!room} aria-pressed={micEnabled} onClick={() => { void toggleMic(); }}>{micEnabled ? <Mic size={20} /> : <MicOff size={20} />}{micEnabled ? "Mute mic" : "Turn on mic"}</button><button type="button" disabled={!room} aria-pressed={cameraEnabled} onClick={() => { void toggleCamera(); }}>{cameraEnabled ? <Camera size={20} /> : <CameraOff size={20} />}{cameraEnabled ? "Turn off camera" : "Turn on camera"}</button><button type="button" className="meeting-leave" onClick={() => { void room?.disconnect(); onLeave(); }}><PhoneOff size={20} /> Leave call</button></div>
    <div className="meeting-grid">
      <div className="meeting-stage" aria-label="Shared product screen">
        <div className="meeting-stage-label">PRODUCT SCREEN</div>
        {screen ? <MediaElement key={screen.key} track={screen.track} label="Live product screen" /> : <div className="meeting-empty"><span className="meeting-empty-icon">◫</span><strong>Waiting for the product screen</strong><p>The operator will share the authorized product tab when it is ready.</p></div>}
      </div>
      <aside className="meeting-side"><h2>People in this call</h2>{cameraTracks.length ? cameraTracks.map((item) => <div className="meeting-person" key={item.key}><MediaElement track={item.track} label={`${participantLabel(item.identity)} camera`} /><span>{participantLabel(item.identity)}</span></div>) : <div className="meeting-person meeting-person--empty"><span>Camera feeds appear here when participants enable them.</span></div>}</aside>
    </div>
    <div className="meeting-audio" aria-label="Remote audio tracks">{audioTracks.map((item) => <MediaElement key={item.key} track={item.track} label={`${participantLabel(item.identity)} audio`} />)}</div>
    {audioBlocked && <button className="meeting-audio-prompt" type="button" onClick={() => { void enableAudio(); }}><Volume2 size={18} /> Enable call audio</button>}
    {controlError && <p className="meeting-error" role="alert">{controlError}</p>}
    {agentUnavailable && <p className="meeting-error" role="alert">The AI guide could not complete its response. Its speech or AI service may be temporarily unavailable. Try your request again.</p>}
    {connection.guestSlug && <GuestHandover sessionId={connection.sessionId} slug={connection.guestSlug} />}
  </section>;
}
