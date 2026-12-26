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

async function setup(t, respond, { getUserMedia, ...options } = {}) {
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
      getUserMedia: getUserMedia ?? (async () => stream),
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
      if (command === "brewcam_start") return { sessionId: "share", signal: { url: "wss://example", topic: "topic" } };
      const result = await respond(command, args);
      return command === "brewcam_offer" ? { batchName: "Batch", ...result } : result;
    },
    ...options,
  });
  const [, , , , , , previewActions, , batchStatus, shareActions, status, timelapse] =
    elements.get("#brewcam-slots").children[0].children;
  await previewActions.children[0].events.click();
  await settle();
  await shareActions.children[0].events.click();
  return { batchStatus, calls, peers, shareActions, status, timelapse };
}

const settle = () => new Promise((resolve) => setImmediate(resolve));

function setupNetwork(t, startBridge, cameras = () => ({ cameras: [] }), respond = () => undefined) {
  t.mock.timers.reset();
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  t.mock.method(console, "error", () => {});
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
      localDescription = { sdp: "test-offer", toJSON: () => ({ type: "answer" }) };
      constructor() { peers.push(this); }
      addTransceiver() {}
      async createOffer() { return {}; }
      async setLocalDescription() {}
      async setRemoteDescription() { this.ontrack?.({ track, streams: [stream] }); }
      addTrack() {}
      async createAnswer() {}
      async getStats() { return [{ type: "inbound-rtp", kind: "video", framesReceived: this.frames ?? 0 }]; }
      getSenders() { return [{ replaceTrack: async (next) => { this.replaced = next; } }]; }
      close() { this.closed = true; }
    },
  })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => previous ? Object.defineProperty(globalThis, key, previous) : delete globalThis[key]);
  }
  const calls = [];
  const brewcam = createBrewCam({
    root: { querySelector: (selector) => elements.get(selector) },
    t: (key) => key,
    installId: "install",
    networkCameras: true,
    invoke: async (command, args) => {
      if (command === "brewcam_cameras") return cameras();
      calls.push({ command, args });
      const answer = respond(command, args);
      if (answer !== undefined) return answer;
      if (command === "open_camera" || command === "reopen_camera") return startBridge(command);
      if (command === "camera_bridge_offer") return "test-answer";
      if (command === "brewcam_start") return { sessionId: "share", signal: { url: "wss://example", topic: "topic" } };
      if (command === "brewcam_offer") return {};
    },
  });
  const [, , camera, wifi, saved, video, buttons, message, batchStatus, shareButtons] =
    elements.get("#brewcam-slots").children[0].children;
  const [, find, , , choose, , address, , , username, , password, rememberToggle] = wifi.children;
  camera.value = "__network_camera__";
  choose.value = "other";
  address.value = "rtsp://192.168.1.5/live";
  username.value = "camera-user";
  password.value = "camera-password";
  const remember = rememberToggle.children[0];
  return {
    address, batchStatus, brewcam, buttons, calls, camera, choose, find, message, password, peers, remember, saved,
    shareButtons, track, video,
  };
}

const opened = (id = "bridge", codec = "H264") => ({ id, codec, identity: "rtsp://192.168.1.5/live" });

test("network camera preview negotiates locally and stops its bridge", async (t) => {
  const { buttons, calls, password, peers, track, video } =
    setupNetwork(t, async () => opened());
  await buttons.children[0].events.click();
  assert.equal(password.value, "");
  assert.equal(video.srcObject.getVideoTracks()[0], track);
  assert.deepEqual(calls.map((call) => call.command), ["open_camera", "camera_bridge_offer"]);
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
  resolveBridge(opened("late-bridge"));
  await starting;
  assert.deepEqual(calls.map((call) => call.command), ["open_camera", "stop_camera_bridge"]);
  assert.equal(calls[1].args.id, "late-bridge");
});

test("a network camera can be shared and stopped, and keeps the same key without revealing its address", async (t) => {
  const keys = [];
  for (let run = 0; run < 2; run += 1) {
    const { buttons, calls, shareButtons } = setupNetwork(t, async () => opened());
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
    setupNetwork(t, async () => opened(), () => answer());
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
  t.mock.timers.tick(15_000);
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
  t.mock.timers.tick(15_000);
  await settle();
  assert.deepEqual(released, ["first", "first"]);
  viewers = [];
  t.mock.timers.tick(15_000);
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
  t.mock.timers.tick(15_000);
  await settle();
  assert.equal(peers[0].connectionState, "closed");
  assert.equal(batchStatus.textContent, "brewcamNoBatchShared");
  assert.equal(status.textContent, "");
  assert.equal(calls.includes("brewcam_stop"), false);
});

function switchTimelapse(timelapse, on) {
  const [checkbox] = timelapse.children[0].children;
  checkbox.checked = on;
  checkbox.events.change();
}

test("no pictures are taken until the timelapse is turned on, and none after it is turned off", async (t) => {
  const timelapseCameras = new Set();
  const { calls, timelapse } = await setup(t, (command) => (command === "brewcam_picture" ? 3_600 : {}), {
    timelapseCameras,
    takePicture: async () => "picture",
  });
  const pictures = () => calls.filter((command) => command === "brewcam_picture").length;
  await settle();
  assert.equal(timelapse.hidden, false);
  assert.equal(timelapse.children[0].children[0].checked, false);
  t.mock.timers.tick(60_000);
  await settle();
  assert.equal(pictures(), 0);

  switchTimelapse(timelapse, true);
  assert.equal(timelapseCameras.size, 1);
  t.mock.timers.tick(10_000);
  await settle();
  assert.equal(pictures(), 1);
  assert.equal(timelapse.children[2].textContent, "brewcamTimelapseNext");
  t.mock.timers.tick(3_599_000);
  await settle();
  assert.equal(pictures(), 1);
  t.mock.timers.tick(1_000);
  await settle();
  assert.equal(pictures(), 2);

  switchTimelapse(timelapse, false);
  assert.equal(timelapseCameras.size, 0);
  t.mock.timers.tick(7_200_000);
  await settle();
  assert.equal(pictures(), 2);
});

test("a camera is opened at up to 1080p, or at its default size when that fails", async (t) => {
  const requests = [];
  const getUserMedia = (fail) => async (constraints) => {
    requests.push(constraints.video);
    if (fail(requests.length)) throw Object.assign(new Error("busy"), { name: fail(requests.length) });
    const track = Object.assign(new Element(), { getSettings: () => ({ deviceId: "camera" }), stop() {} });
    return { getTracks: () => [track], getVideoTracks: () => [track] };
  };
  const elements = await setup(t, () => ({}), { getUserMedia: getUserMedia((count) => count === 1 && "NotReadableError") });
  assert.equal(requests.length, 2);
  assert.equal(requests[0].width.ideal, 1920);
  assert.equal(requests[1].width, undefined);
  assert.ok(elements.calls.includes("brewcam_start"));
});

test("dark and failed pictures are tried again after five minutes", async (t) => {
  let picture = null;
  let fail = true;
  const sent = [];
  const { timelapse } = await setup(t, (command, args) => {
    if (command !== "brewcam_picture") return {};
    sent.push(args);
    if (fail) throw "offline";
    return 7_200;
  }, { takePicture: async () => picture });
  await settle();
  switchTimelapse(timelapse, true);
  t.mock.timers.tick(10_000);
  await settle();
  assert.equal(sent.length, 0);
  assert.equal(timelapse.children[2].textContent, "brewcamTimelapseDark");
  picture = "picture";
  t.mock.timers.tick(300_000);
  await settle();
  assert.deepEqual(sent, [{ sessionId: "share", picture: "picture" }]);
  assert.equal(timelapse.children[2].textContent, "brewcamTimelapseFailed");
  fail = false;
  t.mock.timers.tick(300_000);
  await settle();
  assert.equal(sent.length, 2);
  assert.equal(timelapse.children[2].textContent, "brewcamTimelapseNext");
});

test("pictures stop without a batch and when sharing stops, also while one is being taken", async (t) => {
  let batchName = null;
  let finish;
  const { calls, shareActions, timelapse } = await setup(
    t,
    (command) => (command === "brewcam_offer" ? { batchName } : command === "brewcam_picture" ? 3_600 : {}),
    { takePicture: () => new Promise((resolve) => { finish = resolve; }) }
  );
  await settle();
  switchTimelapse(timelapse, true);
  assert.equal(timelapse.children[2].textContent, "brewcamTimelapseNoBatch");
  t.mock.timers.tick(20_000);
  assert.equal(finish, undefined);
  await settle();
  batchName = "Batch";
  t.mock.timers.tick(15_000);
  await settle();
  t.mock.timers.tick(10_000);
  await settle();
  assert.ok(finish);
  shareActions.children[1].events.click();
  finish("picture");
  await settle();
  t.mock.timers.tick(7_200_000);
  await settle();
  assert.equal(calls.includes("brewcam_picture"), false);
  assert.equal(timelapse.children[2].textContent, "brewcamTimelapseNotShared");
});

test("a shared network camera stops its bridge", async (t) => {
  const { buttons, calls, shareButtons } = setupNetwork(t, async () => opened());
  await buttons.children[0].events.click();
  await settle();
  await shareButtons.children[0].events.click();
  shareButtons.children[1].events.click();
  buttons.children[1].events.click();
  await settle();
  assert.ok(calls.some((call) => call.command === "brewcam_stop"));
  assert.ok(calls.some((call) => call.command === "stop_camera_bridge"));
});

test("a failed check preserves the share and is tried again sooner", async (t) => {
  let offers = 0;
  const { calls, status } = await setup(t, (command) => {
    if (command === "brewcam_offer") {
      if (++offers === 1) throw "server";
      return {};
    }
  });
  await settle();
  assert.equal(offers, 1);
  t.mock.timers.tick(5_000);
  await settle();
  assert.equal(offers, 2);
  t.mock.timers.tick(14_000);
  await settle();
  assert.equal(offers, 2);
  t.mock.timers.tick(1_000);
  await settle();
  assert.equal(offers, 3);
  assert.equal(calls.includes("brewcam_stop"), false);
  assert.equal(status.textContent, "brewcamWaitingViewer");
});

function fakeSignals() {
  const posted = [];
  let listener;
  return {
    posted,
    report: (type) => listener({ data: { topic: "topic", type } }),
    worker: { postMessage: (message) => posted.push(message), addEventListener: (_name, callback) => { listener = callback; } },
  };
}

test("Batchlogg is only asked when it signals, unless someone is watching or the connection is lost", async (t) => {
  const { posted, report, worker } = fakeSignals();
  const asked = [];
  let viewers = [];
  const { peers, shareActions } = await setup(t, (command, args) => {
    if (command !== "brewcam_offer") return;
    asked.push(args.signaled);
    return { viewers };
  }, { signalWorker: worker });
  const wait = async (ms) => {
    t.mock.timers.tick(ms);
    await settle();
  };
  await settle();
  assert.deepEqual(posted, [{ follow: { url: "wss://example", topic: "topic" } }]);
  report("up");
  await settle();
  assert.deepEqual(asked, [false, true]);
  await wait(23 * 60 * 60_000);
  assert.equal(asked.length, 2, "nothing is sent while nobody is watching");

  viewers = [{ viewerId: "first", offer: {} }];
  report("check");
  await settle();
  assert.equal(peers.length, 1);
  await wait(15_000);
  assert.equal(asked.length, 4, "it is checked who is still watching");
  viewers = [];
  await wait(15_000);
  assert.equal(peers[0].connectionState, "closed");
  await wait(60 * 60_000);
  assert.equal(asked.length, 5);

  report("down");
  await settle();
  await wait(15_000);
  assert.deepEqual(asked.slice(5), [false, false]);
  shareActions.children[1].events.click();
  assert.deepEqual(posted.at(-1), { leave: "topic" });
});

test("a signal that arrives during a check is not lost", async (t) => {
  const { report, worker } = fakeSignals();
  const answers = [];
  await setup(t, (command) =>
    command === "brewcam_offer" ? new Promise((resolve) => answers.push(resolve)) : undefined,
  { signalWorker: worker });
  await settle();
  report("up");
  report("check");
  assert.equal(answers.length, 1);
  answers[0]({});
  await settle();
  t.mock.timers.tick(0);
  assert.equal(answers.length, 2);
});

test("an expired session stops sharing and is not checked again", async (t) => {
  let offers = 0;
  const { calls, status } = await setup(t, (command) => {
    if (command === "brewcam_offer" && ++offers > 1) throw "brewcamUnavailable";
  });
  await settle();
  t.mock.timers.tick(15_000);
  await settle();
  assert.equal(status.textContent, "brewcamShareFailed");
  assert.equal(calls.at(-1), "brewcam_stop");
  t.mock.timers.tick(30_000);
  await settle();
  assert.equal(offers, 2);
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
  t.mock.timers.tick(15_000);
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

// The camera key is made on another thread, so this waits for the same kind of work.
const flush = async () => {
  for (let turn = 0; turn < 12; turn += 1) {
    await crypto.subtle.digest("SHA-256", new Uint8Array(1));
    await settle();
  }
};

test("a camera is found on the network, or opened by its brand", async (t) => {
  const { address, buttons, calls, camera, choose, find, remember } = setupNetwork(t, async () => opened(), undefined, (command) => {
    if (command === "find_cameras") return [{ id: "urn:1", name: "Tapo C100", ip: "192.168.1.5", service: "http://192.168.1.5:2020/onvif" }];
    if (command === "remember_camera") return { id: "saved-1", name: "Tapo C100", autoShare: false };
    if (command === "saved_cameras") return [{ id: "saved-1", name: "Tapo C100", autoShare: false }];
  });
  choose.value = "";
  await find.events.click();
  assert.equal(choose.value, "found:urn:1");
  remember.checked = true;
  await buttons.children[0].events.click();
  const { source, password } = calls.find((call) => call.command === "open_camera").args.camera;
  assert.deepEqual(source, { kind: "found", id: "urn:1", service: "http://192.168.1.5:2020/onvif" });
  assert.equal(password, "camera-password");
  assert.deepEqual(calls.find((call) => call.command === "remember_camera").args, { id: "bridge", name: "Tapo C100" });
  assert.equal(camera.value, "saved:saved-1");

  buttons.children[1].events.click();
  camera.value = "__network_camera__";
  choose.value = "tapo";
  address.value = " 192.168.1.7 ";
  await buttons.children[0].events.click();
  assert.deepEqual(calls.findLast((call) => call.command === "open_camera").args.camera.source,
    { kind: "address", address: "rtsp://192.168.1.7:554/stream1" });
});

test("problems with a network camera are explained", async (t) => {
  let answer = async () => { throw "cameraLoginFailed"; };
  const { buttons, choose, message } = setupNetwork(t, () => answer());
  await buttons.children[0].events.click();
  assert.equal(message.textContent, "brewcamWifiLoginFailed");
  choose.value = "";
  await buttons.children[0].events.click();
  assert.equal(message.textContent, "brewcamWifiChooseFirst");
  choose.value = "other";
  answer = async () => opened("bridge", "H265");
  t.mock.method(globalThis.RTCPeerConnection.prototype, "setRemoteDescription", async () => { throw new Error("no video"); });
  await buttons.children[0].events.click();
  assert.equal(message.textContent, "brewcamWifiWrongFormat");
});

test("a lost network camera is opened again without ending the share", async (t) => {
  let reopen = async () => { throw "cameraNoAnswer"; };
  const { brewcam, buttons, calls, message, peers, shareButtons } =
    setupNetwork(t, async (command) => command === "reopen_camera" ? reopen() : opened(), undefined, (command) =>
      command === "brewcam_offer" ? { batchName: "Batch", viewers: [{ viewerId: "v1", offer: { type: "offer" } }] } : undefined);
  await buttons.children[0].events.click();
  await flush();
  await shareButtons.children[0].events.click();
  await flush();
  assert.equal(peers.length, 2);
  // It goes quiet without the connection being closed.
  for (let check = 0; check < 4; check += 1) {
    t.mock.timers.tick(10_000);
    await flush();
  }
  assert.equal(message.textContent, "brewcamReconnecting");
  t.mock.timers.tick(3_000);
  await flush();
  assert.equal(message.textContent, "brewcamReconnecting");
  brewcam.stopPreviewsOnly();
  reopen = async () => opened();
  t.mock.timers.tick(5_000);
  await flush();
  assert.equal(message.textContent, "");
  assert.ok(peers[1].replaced);
  assert.equal(calls.filter((call) => call.command === "reopen_camera").length, 2);
  assert.equal(calls.some((call) => call.command === "brewcam_stop"), false);
});

test("a lost network camera is not tried again after three wrong logins or when it is stopped", async (t) => {
  const { buttons, calls, message, peers } = setupNetwork(t, async (command) => {
    if (command === "reopen_camera") throw "cameraLoginFailed";
    return opened();
  });
  const reopened = () => calls.filter((call) => call.command === "reopen_camera").length;
  const lose = () => {
    peers.at(-1).connectionState = "failed";
    peers.at(-1).onconnectionstatechange();
  };
  await buttons.children[0].events.click();
  lose();
  for (let minute = 0; minute < 5; minute += 1) {
    t.mock.timers.tick(60_000);
    await flush();
  }
  assert.equal(reopened(), 3);
  assert.equal(message.textContent, "brewcamWifiLoginFailed");
  await buttons.children[0].events.click();
  lose();
  buttons.children[1].events.click();
  t.mock.timers.tick(60_000);
  await flush();
  assert.equal(reopened(), 3);
  assert.equal(message.textContent, "");
});

test("a saved camera starts and shares by itself, also when it or Batchlogg is not ready yet", async (t) => {
  let ready = false;
  let online = false;
  const { brewcam, calls, camera, message } = setupNetwork(t, async () => {
    if (!ready) throw "cameraNoAnswer";
    return opened();
  }, () => {
    if (!online) throw "offline";
    return { cameras: [] };
  }, (command) => {
    if (command === "saved_cameras") return [{ id: "a", name: "Cellar", autoShare: true }, { id: "b", name: "Other", autoShare: false }];
  });
  camera.value = "";
  await brewcam.startSaved();
  await flush();
  assert.equal(camera.value, "saved:a");
  assert.equal(message.textContent, "brewcamReconnecting");
  // Connect starts hidden in the tray.
  brewcam.stopPreviewsOnly();
  ready = true;
  t.mock.timers.tick(3_000);
  await flush();
  assert.equal(message.textContent, "");
  assert.equal(calls.some((call) => call.command === "brewcam_start"), false);
  brewcam.stopPreviewsOnly();
  online = true;
  t.mock.timers.tick(30_000);
  await flush();
  const shares = () => calls.filter((call) => call.command === "brewcam_start");
  assert.equal(shares()[0].args.cameraName, "Cellar");
  t.mock.timers.tick(60_000);
  await flush();
  await brewcam.startSaved();
  await flush();
  assert.equal(shares().length, 1);
  assert.deepEqual(calls.filter((call) => call.command === "open_camera").map((call) => call.args.camera), [
    { kind: "saved", id: "a" }, { kind: "saved", id: "a" },
  ]);
});
