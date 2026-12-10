import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";

import { LiveKitAPI } from "livekit-server-sdk";
import { chromium } from "playwright-core";

import { LiveKitRoomService, loadLiveKitConfig } from "../src/modules/livekit/room-service.js";

const config = loadLiveKitConfig(process.env);
const service = new LiveKitRoomService(config);
const api = new LiveKitAPI({
  host: config.LIVEKIT_URL,
  apiKey: config.LIVEKIT_API_KEY,
  secret: config.LIVEKIT_API_SECRET,
  requestTimeout: 10,
});
const sessionId = randomUUID();
const roomName = await service.createRoom(sessionId);
let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;

try {
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const dispatchId = await service.dispatchAgent(roomName, sessionId);
  const dispatches = await api.agentDispatch.listDispatch(roomName);
  assert(dispatches.some((dispatch) => dispatch.id === dispatchId));
  const prospectId = randomUUID();
  const token = await service.participantToken(roomName, "prospect", prospectId);
  const page = await browser.newPage();
  const require = createRequire(import.meta.url);
  await page.goto("about:blank");
  await page.addScriptTag({ path: require.resolve("livekit-client") });
  const connected = await page.evaluate(async ({ url, participantToken }) => {
    const sdk = (window as unknown as { LivekitClient: {
      Room: new () => { connect: (host: string, jwt: string) => Promise<void>; state: string };
    } }).LivekitClient;
    const room = new sdk.Room();
    await room.connect(url, participantToken);
    return room.state;
  }, { url: config.LIVEKIT_URL, participantToken: token });
  assert.equal(connected, "connected");
  const identity = `prospect:${prospectId}`;
  await page.waitForTimeout(1_000);
  assert.equal(await service.participantPresent(roomName, identity), true);
  const expertId = randomUUID();
  const expertToken = await service.participantToken(roomName, "expert", expertId);
  const expertPage = await browser.newPage();
  await expertPage.goto("about:blank");
  await expertPage.addScriptTag({ path: require.resolve("livekit-client") });
  const expertConnected = await expertPage.evaluate(async ({ url, participantToken }) => {
    const sdk = (window as unknown as { LivekitClient: {
      Room: new () => { connect: (host: string, jwt: string) => Promise<void>; state: string };
    } }).LivekitClient;
    const room = new sdk.Room();
    await room.connect(url, participantToken);
    return room.state;
  }, { url: config.LIVEKIT_URL, participantToken: expertToken });
  assert.equal(expertConnected, "connected");
  await expertPage.waitForTimeout(1_000);
  assert.equal(await service.participantPresent(roomName, `expert:${expertId}`), true);
  assert.equal(await service.participantPresent(roomName, identity), true);
  console.log("LiveKit smoke passed: real room, dispatch record, Chrome prospect and expert-role participants in same room, server-side presence.");
} finally {
  await browser?.close();
  await api.room.deleteRoom(roomName);
}
