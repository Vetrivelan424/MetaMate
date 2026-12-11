import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";

import { LiveKitAPI } from "livekit-server-sdk";
import { chromium } from "playwright-core";

import { LiveKitRoomService, loadLiveKitConfig } from "../src/modules/livekit/room-service.js";

async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => { server.listen(0, "127.0.0.1", resolve); });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("No local port available");
  await new Promise<void>((resolve) => { server.close(() => { resolve(); }); });
  return address.port;
}

const config = loadLiveKitConfig(process.env);
const service = new LiveKitRoomService(config);
const api = new LiveKitAPI({
  host: config.LIVEKIT_URL, apiKey: config.LIVEKIT_API_KEY,
  secret: config.LIVEKIT_API_SECRET, requestTimeout: 10,
});
const sessionId = randomUUID();
const roomName = await service.createRoom(sessionId);
const port = await freePort();
const baseUrl = `http://127.0.0.1:${String(port)}`;
const vitePath = fileURLToPath(new URL("../../web/node_modules/vite/bin/vite.js", import.meta.url));
const preview = spawn(process.execPath, [vitePath, "preview", "--host", "127.0.0.1", "--port", String(port), "--strictPort"], {
  cwd: fileURLToPath(new URL("../../web/", import.meta.url)), stdio: "ignore",
});
let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;

try {
  let ready = false;
  for (let attempt = 0; attempt < 50; attempt += 1) {
    try { ready = (await fetch(baseUrl, { signal: AbortSignal.timeout(500) })).ok; if (ready) break; }
    catch { /* preview is still starting */ }
    await new Promise<void>((resolve) => { setTimeout(resolve, 200); });
  }
  assert.ok(ready, "Built web preview did not start");
  browser = await chromium.launch({ channel: "chrome", headless: true, args: [
    "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream",
  ] });
  const context = await browser.newContext({ permissions: ["camera", "microphone"] });
  const prospect = await context.newPage();
  const prospectToken = await service.participantToken(roomName, "prospect", randomUUID());
  await prospect.addInitScript(({ url, token, id }) => {
    history.replaceState({ usr: { url, token, sessionId: id }, key: "meeting-smoke", idx: 0 }, "", "/meeting");
  }, { url: config.LIVEKIT_URL, token: prospectToken, id: sessionId });
  await prospect.goto(`${baseUrl}/meeting`);
  await prospect.waitForFunction(() => document.querySelector(".meeting-status")?.textContent === "Connected", undefined, { timeout: 20_000 });

  const publisher = await context.newPage();
  await publisher.goto(baseUrl);
  const require = createRequire(import.meta.url);
  await publisher.addScriptTag({ path: require.resolve("livekit-client") });
  const expertToken = await service.participantToken(roomName, "expert", randomUUID());
  const workerToken = await service.participantToken(roomName, "worker", randomUUID());
  await publisher.evaluate(async ({ url, token, screenToken }) => {
    const sdk = (window as unknown as { LivekitClient: typeof import("livekit-client") }).LivekitClient;
    const room = new sdk.Room();
    await room.connect(url, token);
    await room.localParticipant.setCameraEnabled(true);
    await room.localParticipant.setMicrophoneEnabled(true);
    const workerRoom = new sdk.Room();
    await workerRoom.connect(url, screenToken);
    const canvas = document.createElement("canvas");
    canvas.width = 640; canvas.height = 360;
    canvas.style.display = "none";
    document.body.appendChild(canvas);
    const context2d = canvas.getContext("2d");
    if (!context2d) throw new Error("Canvas unavailable");
    context2d.fillStyle = "#dc2626";
    context2d.fillRect(0, 0, 640, 360);
    const [track] = canvas.captureStream(15).getVideoTracks();
    if (!track) throw new Error("Synthetic screen track unavailable");
    const screen = window as unknown as { meetingScreenColor: string; meetingTestCanvas: HTMLCanvasElement; meetingWorkerRoom: typeof workerRoom };
    screen.meetingScreenColor = "#dc2626";
    window.setInterval(() => {
      context2d.fillStyle = screen.meetingScreenColor;
      context2d.fillRect(0, 0, 640, 360);
    }, 100);
    await workerRoom.localParticipant.publishTrack(track, { source: sdk.Track.Source.ScreenShare });
    screen.meetingTestCanvas = canvas;
    screen.meetingWorkerRoom = workerRoom;
  }, { url: config.LIVEKIT_URL, token: expertToken, screenToken: workerToken });

  await prospect.locator('video[aria-label="Live product screen"]').waitFor({ timeout: 20_000 });
  await prospect.waitForFunction(() => {
    const video = document.querySelector<HTMLVideoElement>('video[aria-label="Live product screen"]');
    return !!video && video.videoWidth > 0 && video.readyState >= 2;
  }, undefined, { timeout: 20_000 });
  await prospect.waitForFunction(() => !!document.querySelector<HTMLVideoElement>('video[aria-label$="camera"]')?.videoWidth, undefined, { timeout: 20_000 });
  await prospect.locator('audio[aria-label$="audio"]').waitFor({ state: "attached", timeout: 20_000 });
  const remoteAudioLive = await prospect.locator('audio[aria-label$="audio"]').evaluate((element) => {
    const source = (element as HTMLAudioElement).srcObject;
    return source instanceof MediaStream && source.getAudioTracks().some((track) => track.readyState === "live");
  });
  assert.equal(remoteAudioLive, true, "Remote audio track was not attached");
  await prospect.getByRole("button", { name: "Turn on mic" }).click();
  await prospect.getByRole("button", { name: "Mute mic" }).waitFor();
  await prospect.getByRole("button", { name: "Turn on camera" }).click();
  await prospect.getByRole("button", { name: "Turn off camera" }).waitFor();
  const red = await prospect.evaluate(() => {
    const video = document.querySelector<HTMLVideoElement>('video[aria-label="Live product screen"]');
    const canvas = document.createElement("canvas");
    canvas.width = 1; canvas.height = 1;
    const context2d = canvas.getContext("2d");
    if (!video || !context2d) throw new Error("Remote screen unavailable");
    context2d.drawImage(video, 0, 0, 1, 1);
    return Array.from(context2d.getImageData(0, 0, 1, 1).data);
  });
  assert.ok((red[0] ?? 0) > (red[2] ?? 0), "Remote screen did not show the first frame");
  await publisher.evaluate(() => {
    (window as unknown as { meetingScreenColor: string }).meetingScreenColor = "#2563eb";
  });
  await prospect.waitForFunction(() => {
    const video = document.querySelector<HTMLVideoElement>('video[aria-label="Live product screen"]');
    const canvas = document.createElement("canvas");
    canvas.width = 1; canvas.height = 1;
    const context2d = canvas.getContext("2d");
    if (!video || !context2d || !video.videoWidth) return false;
    context2d.drawImage(video, 0, 0, 1, 1);
    const pixel = context2d.getImageData(0, 0, 1, 1).data;
    return (pixel[2] ?? 0) > (pixel[0] ?? 0);
  }, undefined, { timeout: 20_000 });
  await mkdir(new URL("../../web/test-results/", import.meta.url), { recursive: true });
  await prospect.screenshot({ path: fileURLToPath(new URL("../../web/test-results/meeting.png", import.meta.url)), fullPage: true });
  await prospect.getByRole("button", { name: "Leave call" }).click();
  await prospect.waitForURL(baseUrl + "/");
  console.log("T07 live meeting smoke passed: three real LiveKit participants, remote screen frame changes, camera/audio tracks, local controls and leave.");
} finally {
  await browser?.close();
  preview.kill();
  await api.room.deleteRoom(roomName);
}
