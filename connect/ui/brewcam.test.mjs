import assert from "node:assert/strict";
import test from "node:test";
import { createBrewCam } from "./brewcam.js";

class Element {
  constructor() {
    this.children = [];
    this.value = "";
    this.selectedOptions = [];
    this.classList = { toggle() {} };
    this.events = {};
  }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
  add(child) { this.append(child); }
  addEventListener(name, callback) { this.events[name] = callback; }
  setAttribute() {}
  async play() {}
}

async function setup(t, respond) {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  const elements = new Map(
    ["#brewcam-slots", "#brewcam-tabs", "#brewcam-add", "#brewcam-limit", "#brewcam-status"]
      .map((selector) => [selector, new Element()])
  );
  const track = new Element();
  track.getSettings = () => ({ deviceId: "camera" });
  track.stop = () => {};
  const stream = { getTracks: () => [track], getVideoTracks: () => [track] };
  const peers = [];
  t.mock.method(console, "warn", () => {});
  t.mock.method(console, "error", () => {});
  for (const [key, value] of Object.entries({
    document: { createElement: () => new Element() },
    Option: class {},
    navigator: { mediaDevices: {
      enumerateDevices: async () => [{ kind: "videoinput", deviceId: "camera" }],
      getUserMedia: async () => stream,
    } },
    RTCPeerConnection: class {
      iceGatheringState = "complete";
      localDescription = { toJSON: () => ({ type: "answer" }) };
      encodings = [{}];
      candidateType = "host";
      constructor(configuration) { this.configuration = configuration; peers.push(this); }
      addTrack() {}
      async setRemoteDescription() {}
      async createAnswer() {}
      async setLocalDescription() {}
      async getStats() {
        return new Map([
          ["transport", { type: "transport", selectedCandidatePairId: "pair" }],
          ["pair", { type: "candidate-pair", localCandidateId: "local", remoteCandidateId: "remote" }],
          ["local", { type: "local-candidate", candidateType: "host" }],
          ["remote", { type: "remote-candidate", candidateType: this.candidateType }],
        ]);
      }
      getSenders() {
        return [{
          track: { kind: "video" },
          getParameters: () => ({ encodings: this.encodings.map((encoding) => ({ ...encoding })) }),
          setParameters: async (parameters) => { this.encodings = parameters.encodings; },
        }];
      }
      close() { this.connectionState = "closed"; }
    },
  })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => previous ? Object.defineProperty(globalThis, key, previous) : delete globalThis[key]);
  }
  const calls = [];
  createBrewCam({
    root: { querySelector: (selector) => elements.get(selector) },
    t: (key) => key,
    installId: "install",
    invoke: async (command, args) => {
      if (command === "brewcam_cameras") return { cameras: [] };
      calls.push(command);
      if (command === "brewcam_start") return "share";
      const result = await respond(command, args);
      return command === "brewcam_offer" ? { batchName: "Batch", ...result } : result;
    },
  });
  const [, , , , , previewActions, , batchStatus, shareActions, status] =
    elements.get("#brewcam-slots").children[0].children;
  await previewActions.children[0].events.click();
  await settle();
  await shareActions.children[0].events.click();
  return { batchStatus, calls, peers, status };
}

const settle = () => new Promise((resolve) => setImmediate(resolve));

function setupNetwork(t, startBridge, cameras = () => ({ cameras: [] })) {
  const elements = new Map(
    ["#brewcam-slots", "#brewcam-tabs", "#brewcam-add", "#brewcam-limit", "#brewcam-status"]
      .map((selector) => [selector, new Element()])
  );
  const track = new Element();
  track.kind = "video";
  track.stop = t.mock.fn();
  const stream = { getTracks: () => [track], getVideoTracks: () => [track] };
  const peers = [];
  for (const [key, value] of Object.entries({
    document: { createElement: () => new Element() },
    Option: class {},
    navigator: { mediaDevices: { enumerateDevices: async () => [] } },
    RTCPeerConnection: class {
      iceGatheringState = "complete";
      localDescription = { sdp: "test-offer" };
      constructor() { peers.push(this); }
      addTransceiver() {}
      async createOffer() { return {}; }
      async setLocalDescription() {}
      async setRemoteDescription() { this.ontrack({ track, streams: [stream] }); }
      close() { this.closed = true; }
    },
  })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => previous ? Object.defineProperty(globalThis, key, previous) : delete globalThis[key]);
  }
  const calls = [];
  createBrewCam({
    root: { querySelector: (selector) => elements.get(selector) },
    t: (key) => key,
    installId: "install",
    networkCameras: true,
    invoke: async (command, args) => {
      if (command === "brewcam_cameras") return cameras();
      calls.push({ command, args });
      if (command === "start_camera_bridge") return startBridge();
      if (command === "camera_bridge_offer") return "test-answer";
      if (command === "brewcam_start") return "share";
      if (command === "brewcam_offer") return {};
    },
  });
  const [, , camera, fields, video, buttons, , batchStatus, shareButtons] =
    elements.get("#brewcam-slots").children[0].children;
  const [, , address, , username, , password] = fields.children;
  camera.value = "__network_camera__";
  camera.events.change();
  address.value = "rtsp://192.168.1.5/live";
  username.value = "camera-user";
  password.value = "camera-password";
  return { batchStatus, buttons, calls, password, peers, shareButtons, track, video };
}

test("network camera preview negotiates locally and stops its bridge", async (t) => {
  const { buttons, calls, password, peers, track, video } =
    setupNetwork(t, async () => ({ id: "bridge" }));
  await buttons.children[0].events.click();
  assert.equal(password.value, "");
  assert.equal(video.srcObject.getVideoTracks()[0], track);
  assert.deepEqual(calls.map((call) => call.command), ["start_camera_bridge", "camera_bridge_offer"]);
  assert.deepEqual(calls[1].args, { id: "bridge", offer: "test-offer" });
  buttons.children[1].events.click();
  await settle();
  assert.equal(peers[0].closed, true);
  assert.equal(track.stop.mock.callCount(), 1);
  assert.equal(calls.at(-1).command, "stop_camera_bridge");
});

test("cancelling while a bridge starts stops the eventual bridge", async (t) => {
  let resolveBridge;
  const { buttons, calls, password } =
    setupNetwork(t, () => new Promise((resolve) => { resolveBridge = resolve; }));
  const starting = buttons.children[0].events.click();
  assert.equal(password.value, "");
  buttons.children[1].events.click();
  resolveBridge({ id: "late-bridge" });
  await starting;
  assert.deepEqual(calls.map((call) => call.command), ["start_camera_bridge", "stop_camera_bridge"]);
  assert.equal(calls[1].args.id, "late-bridge");
});

test("a network camera can be shared and stopped, and keeps the same key without revealing its address", async (t) => {
  const keys = [];
  for (let run = 0; run < 2; run += 1) {
    const { buttons, calls, shareButtons } = setupNetwork(t, async () => ({ id: "bridge" }));
    await buttons.children[0].events.click();
    await settle();
    await shareButtons.children[0].events.click();
    const { args } = calls.find((call) => call.command === "brewcam_start");
    assert.match(args.cameraKey, /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
    assert.deepEqual(Object.keys(args), ["cameraName", "cameraKey"]);
    assert.doesNotMatch(JSON.stringify(args), /192\.168/);
    keys.push(args.cameraKey);
    shareButtons.children[1].events.click();
  }
  assert.equal(keys[0], keys[1]);
});

test("a camera is not shared before it is known which batch would show it", async (t) => {
  let answer = () => { throw "offline"; };
  const { batchStatus, buttons, calls, shareButtons } =
    setupNetwork(t, async () => ({ id: "bridge" }), () => answer());
  await buttons.children[0].events.click();
  await settle();
  assert.equal(shareButtons.children[0].disabled, true);
  assert.equal(batchStatus.textContent, "brewcamBatchUnknown");
  await shareButtons.children[0].events.click();
  assert.equal(calls.some((call) => call.command === "brewcam_start"), false);
});

test("two viewers have their own connections, and a lost one gives its place back", async (t) => {
  const released = [];
  let viewers = [{ viewerId: "first", offer: {} }];
  const { calls, peers, status } = await setup(t, (command, args) => {
    if (command === "brewcam_offer") return { viewers };
    if (command === "brewcam_release_viewer") released.push(args.viewerId);
  });
  const connect = (peer) => {
    peer.connectionState = "connected";
    peer.onconnectionstatechange();
  };
  await settle();
  connect(peers[0]);
  viewers = [{ viewerId: "first", offer: null }, { viewerId: "second", offer: {} }];
  t.mock.timers.tick(1_500);
  await settle();
  assert.equal(peers.length, 2);
  assert.equal(status.textContent, "brewcamViewers brewcamConnected", "a second viewer does not disturb the first");
  connect(peers[1]);
  peers[0].connectionState = "failed";
  peers[0].onconnectionstatechange();
  assert.deepEqual(released, ["first"]);
  assert.equal(peers[1].connectionState, "connected");
  assert.equal(status.textContent, "brewcamViewers brewcamConnected");

  // The place was not given back, for example while offline, so it is tried again.
  t.mock.timers.tick(1_500);
  await settle();
  assert.deepEqual(released, ["first", "first"]);
  viewers = [];
  t.mock.timers.tick(1_500);
  await settle();
  assert.equal(peers[1].connectionState, "closed");
  assert.equal(status.textContent, "brewcamWaitingViewer");
  assert.equal(calls.filter((command) => command === "brewcam_answer").length, 2);
});

test("the viewer is disconnected when the camera is moved off its batch", async (t) => {
  let offer = { viewers: [{ viewerId: "first", offer: {} }] };
  const { batchStatus, calls, peers, status } = await setup(t, (command) => {
    if (command === "brewcam_offer") return offer;
  });
  await settle();
  assert.equal(batchStatus.textContent, "brewcamOnBatch");
  offer = { viewers: [], batchName: null };
  t.mock.timers.tick(1_500);
  await settle();
  assert.equal(peers[0].connectionState, "closed");
  assert.equal(batchStatus.textContent, "brewcamNoBatchShared");
  assert.equal(status.textContent, "");
  assert.equal(calls.includes("brewcam_stop"), false);
});

test("a shared network camera stops its bridge", async (t) => {
  const { buttons, calls, shareButtons } = setupNetwork(t, async () => ({ id: "bridge" }));
  await buttons.children[0].events.click();
  await settle();
  await shareButtons.children[0].events.click();
  shareButtons.children[1].events.click();
  buttons.children[1].events.click();
  await settle();
  assert.ok(calls.some((call) => call.command === "brewcam_stop"));
  assert.ok(calls.some((call) => call.command === "stop_camera_bridge"));
});

test("a failed offer check and heartbeat preserve the share and the heartbeat retries", async (t) => {
  let offers = 0;
  let heartbeats = 0;
  const { calls, status } = await setup(t, (command) => {
    if (command === "brewcam_offer") {
      if (++offers === 1) throw "server";
      return {};
    }
    if (command === "brewcam_heartbeat" && ++heartbeats === 1) throw "offline";
  });
  t.mock.timers.tick(15_000);
  await settle();
  assert.ok(offers > 1);
  assert.equal(heartbeats, 1);
  assert.equal(calls.includes("brewcam_stop"), false);
  t.mock.timers.tick(5_000);
  await settle();
  assert.equal(heartbeats, 2);
  assert.equal(status.textContent, "brewcamWaitingViewer");
});

test("an expired session stops sharing and does not retry the heartbeat", async (t) => {
  const { calls, status } = await setup(t, (command) => {
    if (command === "brewcam_offer") return {};
    if (command === "brewcam_heartbeat") throw "brewcamUnavailable";
  });
  t.mock.timers.tick(15_000);
  await settle();
  assert.equal(status.textContent, "brewcamShareFailed");
  assert.equal(calls.at(-1), "brewcam_stop");
  t.mock.timers.tick(30_000);
  assert.equal(calls.filter((command) => command === "brewcam_heartbeat").length, 1);
});

test("after a peer fails, another viewer can connect to the same camera share", async (t) => {
  let offer = { viewers: [{ viewerId: "first", offer: {} }] };
  const { calls, peers, status } = await setup(t, (command) => {
    if (command === "brewcam_offer") return offer;
  });
  await settle();
  assert.ok(calls.includes("brewcam_answer"));
  peers[0].connectionState = "failed";
  peers[0].onconnectionstatechange();
  assert.equal(peers[0].connectionState, "closed");
  assert.equal(status.textContent, "brewcamDirectFailed");
  offer = { viewers: [{ viewerId: "second", offer: {} }] };
  t.mock.timers.tick(1_500);
  await settle();
  assert.equal(calls.filter((command) => command === "brewcam_answer").length, 2);
  assert.equal(calls.includes("brewcam_stop"), false);
});

test("a relayed viewer uses the TURN servers, is capped at 1 Mbps and ends after 31 minutes", async (t) => {
  const iceServers = [{ urls: "turn:turn.example.com:3478", username: "u", credential: "c" }];
  const { calls, peers, status } = await setup(t, (command) => {
    if (command === "brewcam_offer") return { viewers: [{ viewerId: "viewer", offer: {} }] };
    if (command === "brewcam_ice_servers") return { iceServers, relay: true };
  });
  await settle();
  assert.deepEqual(peers[0].configuration, { iceServers });
  peers[0].candidateType = "relay";
  peers[0].connectionState = "connected";
  peers[0].onconnectionstatechange();
  await settle();
  assert.equal(status.textContent, "brewcamViewers brewcamConnectedRelay");
  assert.deepEqual(peers[0].encodings, [{ maxBitrate: 1_000_000 }]);
  t.mock.timers.tick(31 * 60_000);
  assert.equal(peers[0].connectionState, "closed");
  assert.equal(status.textContent, "brewcamRelayLimit");
  assert.equal(calls.includes("brewcam_stop"), false);
});

test("a direct viewer keeps the default bitrate and has no time limit", async (t) => {
  const { peers, status } = await setup(t, (command) => {
    if (command === "brewcam_offer") return { viewers: [{ viewerId: "viewer", offer: {} }] };
  });
  await settle();
  assert.deepEqual(peers[0].configuration.iceServers, [{ urls: "stun:stun.l.google.com:19302" }]);
  peers[0].connectionState = "connected";
  peers[0].onconnectionstatechange();
  await settle();
  assert.equal(status.textContent, "brewcamViewers brewcamConnected");
  assert.deepEqual(peers[0].encodings, [{}]);
  t.mock.timers.tick(31 * 60_000);
  assert.equal(peers[0].connectionState, "connected");
});
