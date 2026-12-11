import { Room, RoomEvent, Track } from "livekit-client";

interface CaptureStart {
  type: "metamate:offscreen-start";
  target: "offscreen";
  streamId: string;
  livekitUrl: string;
  workerToken: string;
}

let room: Room | undefined;
let stream: MediaStream | undefined;

function stop(): void {
  const activeRoom = room;
  room = undefined;
  if (activeRoom) void activeRoom.disconnect();
  stream?.getTracks().forEach((track) => { track.stop(); });
  stream = undefined;
}

function unexpectedStop(): void {
  if (!room) return;
  stop();
  void chrome.runtime.sendMessage({ target: "background", type: "metamate:capture-ended" }).catch(() => undefined);
}

async function start(input: CaptureStart): Promise<void> {
  stop();
  const constraints = {
    mandatory: { chromeMediaSource: "tab", chromeMediaSourceId: input.streamId },
  } as unknown as MediaTrackConstraints;
  stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: constraints });
  const [track] = stream.getVideoTracks();
  if (!track) throw new Error("No captured video track was available");
  track.addEventListener("ended", unexpectedStop);
  room = new Room({ adaptiveStream: true, dynacast: true });
  room.on(RoomEvent.Disconnected, unexpectedStop);
  await room.connect(input.livekitUrl, input.workerToken);
  await room.localParticipant.publishTrack(track, {
    name: "metamate-product-tab", source: Track.Source.ScreenShare,
  });
}

chrome.runtime.onMessage.addListener((message: unknown, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id || typeof message !== "object" || message === null
    || !("target" in message) || message.target !== "offscreen" || !("type" in message)) return false;
  if (message.type === "metamate:offscreen-stop") {
    stop();
    sendResponse({ ok: true });
    return true;
  }
  if (message.type !== "metamate:offscreen-start" || !("streamId" in message)
    || !("livekitUrl" in message) || !("workerToken" in message)
    || typeof message.streamId !== "string" || typeof message.livekitUrl !== "string"
    || typeof message.workerToken !== "string") return false;
  void start(message as unknown as CaptureStart).then(() => {
    sendResponse({ ok: true, state: "published" });
  }).catch(() => {
    stop();
    sendResponse({ ok: false, state: "error" });
  });
  return true;
});
