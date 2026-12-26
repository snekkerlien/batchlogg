import { createWifiFields } from "./wificamera.js";

export const MAX_CAMERAS = 4;
// Batchlogg allows no more than this; it is only shown here.
const MAX_VIEWERS = 2;
const NETWORK_CAMERA = "__network_camera__";
const SAVED_CAMERA = "saved:";
// Asks for new viewers and keeps the camera shared, which ends after a minute without it. This is only done
// while someone is watching, or while Batchlogg can't signal Connect (see signals.js).
const OFFER_POLL_MS = 15_000;
const OFFER_RETRY_MS = 5_000;
// Batchlogg keeps a camera that can be signaled shared for a week.
const SIGNALED_POLL_MS = 24 * 60 * 60_000;
const FALLBACK_RTC_CONFIGURATION = { iceServers: [{ urls: "stun:stun.l.google.com:19302" }] };
// Relayed video is metered, so it is capped well below the default bitrate.
const RELAY_MAX_BITRATE = 1_000_000;
// The web viewer ends relayed views after 30 minutes; this backstop also covers older or modified viewers.
const RELAY_VIEW_LIMIT_MS = 31 * 60_000;
// The first picture waits until a camera that was just started has adjusted to the light.
const FIRST_PICTURE_MS = 10_000;
const PICTURE_RETRY_MS = 5 * 60_000;
const MAX_PICTURE_WAIT_MS = 24 * 60 * 60_000;
const PICTURE_TIMEOUT_MS = 15_000;
const PICTURE_SIZE = 1280;
// Batchlogg accepts pictures up to 400 KB, which is this many base64 characters.
const MAX_PICTURE_LENGTH = Math.floor((400 * 1024) / 3) * 4;
const PICTURE_QUALITIES = [0.75, 0.55, 0.35];
// Cameras that cannot do this use the closest they have.
const CAMERA_FORMAT = { width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } };
// Average brightness from 0 to 255. Below this the picture shows nothing, such as in a closed fridge.
const DARK_PICTURE = 12;
const SHARE_PROBLEMS = ["brewcamShareFailed", "brewcamShareStopFailed", "brewcamDirectFailed"];
// A Wi-Fi camera that is lost is tried again after these waits, and then at the last one until it is stopped.
const RECONNECT_MS = [3_000, 5_000, 10_000, 20_000, 30_000, 60_000];
// Cameras can block an account after too many wrong logins.
const MAX_LOGIN_FAILURES = 3;
const WATCH_MS = 10_000;
const MAX_SILENT_CHECKS = 3;
const AUTO_SHARE_RETRY_MS = 30_000;
const NETWORK_ERRORS = {
  cameraInvalidAddress: "brewcamNetworkInvalid",
  cameraLoginFailed: "brewcamWifiLoginFailed",
  cameraNoAnswer: "brewcamWifiNoAnswer",
  cameraNoStream: "brewcamWifiNoStream",
  cameraNotSaved: "brewcamWifiSavedProblem",
  cameraBridgeLimit: "brewcamNetworkBridgeFailed",
  signedOut: "errorSignedOut",
};
// Trying again does not help with these.
const FINAL_NETWORK_ERRORS = ["cameraInvalidAddress", "cameraNotSaved", "signedOut"];
const CAMERA_ERRORS = {
  NotAllowedError: "brewcamPermissionDenied",
  NotFoundError: "brewcamNoCamera",
  NotReadableError: "brewcamCameraBusy",
  OverconstrainedError: "brewcamCameraUnavailable",
};

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// Without trickle ICE the description is sent once, so send it as soon as a public (STUN) address,
// or a relay address when a relay is available, is known rather than waiting for every network
// adapter to finish; slow adapters can take seconds.
function waitForIceGathering(peer, relay) {
  const maxWaitMs = relay ? 4_000 : 2_000;
  const readyType = relay ? "relay" : "srflx";
  if (peer.iceGatheringState === "complete") return Promise.resolve();
  return new Promise((resolve) => {
    let settleTimer = null;
    const finish = () => {
      clearTimeout(maxTimer);
      clearTimeout(settleTimer);
      peer.removeEventListener("icegatheringstatechange", onState);
      peer.removeEventListener("icecandidate", onCandidate);
      resolve();
    };
    const maxTimer = setTimeout(finish, maxWaitMs);
    function onState() {
      if (peer.iceGatheringState === "complete") finish();
    }
    function onCandidate(event) {
      // A short pause lets the IPv4 and IPv6 public addresses arrive together.
      if (event.candidate?.type === readyType && !settleTimer) settleTimer = setTimeout(finish, 150);
    }
    peer.addEventListener("icegatheringstatechange", onState);
    peer.addEventListener("icecandidate", onCandidate);
  });
}

async function loadRtcConfiguration(invoke) {
  try {
    const result = await invoke("brewcam_ice_servers");
    if (Array.isArray(result?.iceServers) && result.iceServers.length > 0) {
      return { configuration: { iceServers: result.iceServers }, relay: result.relay === true };
    }
  } catch (error) {
    console.warn("Could not load BrewCam relay servers; allowing direct connections only:", error);
  }
  return { configuration: FALLBACK_RTC_CONFIGURATION, relay: false };
}

async function usesRelay(peer) {
  const stats = await peer.getStats();
  let pair;
  stats.forEach((report) => {
    if (report.type === "transport" && report.selectedCandidatePairId) pair = stats.get(report.selectedCandidatePairId);
  });
  if (!pair) {
    stats.forEach((report) => {
      if (!pair && report.type === "candidate-pair" && (report.selected || (report.nominated && report.state === "succeeded"))) {
        pair = report;
      }
    });
  }
  if (!pair) return false;
  return stats.get(pair.localCandidateId)?.candidateType === "relay" ||
    stats.get(pair.remoteCandidateId)?.candidateType === "relay";
}

async function capRelayBitrate(peer) {
  await Promise.all(peer.getSenders().filter((sender) => sender.track?.kind === "video").map(async (sender) => {
    const parameters = sender.getParameters();
    if (!parameters.encodings?.length) return;
    for (const encoding of parameters.encodings) encoding.maxBitrate = RELAY_MAX_BITRATE;
    await sender.setParameters(parameters);
  }));
}

/** A small JPEG of what the camera shows now as base64, or null when it is too dark to see anything. */
async function capturePicture(track) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error("The camera sent no picture.")), PICTURE_TIMEOUT_MS);
  });
  // This waits for a new frame, so a camera that has frozen does not give the same picture again. It also
  // works while Connect is hidden in the tray.
  const frame = await Promise.race([new ImageCapture(track).grabFrame(), timeout]).finally(() => clearTimeout(timer));
  const scale = Math.min(1, PICTURE_SIZE / Math.max(frame.width, frame.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(frame.width * scale);
  canvas.height = Math.round(frame.height * scale);
  const context = canvas.getContext("2d", { willReadFrequently: true });
  context.drawImage(frame, 0, 0, canvas.width, canvas.height);
  frame.close();
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
  let sum = 0;
  for (let index = 0; index < data.length; index += 4) sum += data[index] + data[index + 1] + data[index + 2];
  if (sum / ((data.length / 4) * 3) < DARK_PICTURE) return null;
  let picture;
  for (const quality of PICTURE_QUALITIES) {
    picture = canvas.toDataURL("image/jpeg", quality).split(",")[1];
    if (picture.length <= MAX_PICTURE_LENGTH) break;
  }
  return picture;
}

async function openCamera(deviceId) {
  const device = deviceId ? { deviceId: { exact: deviceId } } : {};
  try {
    return await navigator.mediaDevices.getUserMedia({ audio: false, video: { ...device, ...CAMERA_FORMAT } });
  } catch (error) {
    if (error?.name !== "NotReadableError" && error?.name !== "AbortError") throw error;
    // Several cameras on one USB hub may not have room for large video, but still work with the default size.
    return navigator.mediaDevices.getUserMedia({ audio: false, video: deviceId ? device : true });
  }
}

function shareEnded(error) {
  return error === "brewcamUnavailable" || error === "signedOut" ||
    error === "requiresPro" || error === "restricted";
}

// Batchlogg remembers a camera's batch by this key, so it is the same every time the camera is used on
// this PC. It does not reveal the camera's address.
async function makeCameraKey(installId, cameraId) {
  const bytes = new TextEncoder().encode(`${installId}|${cameraId}`);
  const hash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))]
    .map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return [hash.slice(0, 8), hash.slice(8, 12), hash.slice(12, 16), hash.slice(16, 20), hash.slice(20, 32)].join("-");
}

/**
 * Each camera slot owns one local preview and at most one share session, with a connection to each viewer.
 * timelapseCameras is a set of the keys of the cameras that take pictures for a timelapse.
 */
export function createBrewCam({
  root, t, invoke, installId, openBatchlogg, networkCameras = false,
  timelapseCameras = new Set(), formatTime = String, takePicture = capturePicture,
  signalWorker = null,
}) {
  const list = root.querySelector("#brewcam-slots");
  const tabs = root.querySelector("#brewcam-tabs");
  const addButton = root.querySelector("#brewcam-add");
  const limitHint = root.querySelector("#brewcam-limit");
  const badge = root.querySelector("#brewcam-status");
  const slots = [];
  // One camera is shown at a time, so the card stays the same height however many are added.
  let selected = null;
  let cameras = [];
  // Wi-Fi cameras Connect remembers for this account.
  let savedCameras = [];
  let savedStarted = false;
  // Camera key to the name of the batch it returns to when shared. Null until Batchlogg has answered.
  let batchNames = null;

  const isOn = (slot) => Boolean(slot.stream) || slot.reconnecting;
  const savedCamera = (slot) => savedCameras.find((camera) => SAVED_CAMERA + camera.id === slot.refs.camera.value);

  function cameraInUse(deviceId, except) {
    return Boolean(deviceId) && slots.some((slot) => slot !== except && isOn(slot) && slot.deviceId === deviceId);
  }

  function fillCameraSelect(slot) {
    const select = slot.refs.camera;
    const value = isOn(slot) ? slot.deviceId : select.value;
    select.replaceChildren(new Option(t("brewcamDefaultCamera"), ""));
    for (const camera of savedCameras) select.add(new Option(camera.name || t("brewcamWifiUnnamed"), SAVED_CAMERA + camera.id));
    for (const [index, camera] of cameras.entries()) {
      select.add(new Option(camera.label || t("brewcamCameraNumber", { number: index + 1 }), camera.deviceId));
    }
    if (networkCameras) select.add(new Option(t("brewcamNetworkCamera"), NETWORK_CAMERA));
    select.value = (networkCameras && value === NETWORK_CAMERA) ||
      savedCameras.some((camera) => SAVED_CAMERA + camera.id === value) ||
      cameras.some((camera) => camera.deviceId === value) ? value : "";
  }

  async function loadBatches() {
    try {
      const result = await invoke("brewcam_cameras");
      batchNames = new Map(result.cameras.map((camera) => [camera.cameraKey, camera.batchName]));
    } catch {
      // Keep what is already known; it is asked for again regularly.
      return;
    }
    for (const slot of slots) if (!slot.sessionId) renderSlot(slot);
  }

  // Who can see the video depends on the batch, so it is shown before the camera is shared too.
  function batchText(slot) {
    if (!slot.stream) return "";
    if (slot.sessionId) {
      if (slot.batchName === undefined) return "";
      return slot.batchName ? t("brewcamOnBatch", { batch: slot.batchName }) : t("brewcamNoBatchShared");
    }
    if (!batchNames) return t("brewcamBatchUnknown");
    const name = batchNames.get(slot.cameraKey);
    return name ? t("brewcamReturnsToBatch", { batch: name }) : t("brewcamNoBatch");
  }

  async function refreshCameras() {
    try {
      cameras = (await navigator.mediaDevices.enumerateDevices()).filter((device) => device.kind === "videoinput");
    } catch {
      cameras = [];
    }
    for (const slot of slots) fillCameraSelect(slot);
  }

  function renderBadge() {
    const active = slots.filter(isOn).length;
    badge.textContent = active ? t("brewcamActiveCount", { count: active }) : t("brewcamStopped");
    badge.classList.toggle("badge-idle", !active);
    badge.classList.toggle("badge-wifi", Boolean(active));
  }

  // Cameras behind the other tabs keep running, so each tab shows how its camera is doing.
  function renderTab(slot, number) {
    const { item, tab, tabName } = slot.refs;
    const active = slot === selected;
    const problem = Boolean(slot.errorKey) || SHARE_PROBLEMS.includes(slot.shareKey);
    const [state, stateKey] = problem ? ["problem", "brewcamTabProblem"]
      : slot.sessionId ? ["sharing", "brewcamTabSharing"]
      : slot.stream ? ["live", "brewcamLive"]
      : ["off", "brewcamStopped"];
    const name = t("brewcamCameraNumber", { number });
    tabName.textContent = name;
    tab.className = `brewcam-tab is-${state}`;
    tab.title = t(stateKey);
    tab.tabIndex = active ? 0 : -1;
    tab.setAttribute("aria-label", `${name}, ${t(stateKey)}`);
    tab.setAttribute("aria-selected", String(active));
    item.hidden = !active;
  }

  function selectSlot(slot) {
    selected = slot;
    for (const [index, other] of slots.entries()) renderTab(other, index + 1);
  }

  function renderSlot(slot) {
    const { refs } = slot;
    const number = slots.indexOf(slot) + 1;
    // A removed camera can still finish stopping.
    if (!number) return;
    renderTab(slot, number);
    const on = isOn(slot);
    const live = on && !slot.reconnecting;
    const busy = Boolean(slot.sessionId) || slot.starting;
    refs.title.textContent = t("brewcamCameraNumber", { number });
    refs.status.textContent = t(live ? "brewcamLive" : on ? "brewcamTabProblem" : "brewcamStopped");
    refs.status.classList.toggle("badge-idle", !live);
    refs.status.classList.toggle("badge-wifi", live);
    refs.remove.textContent = t("brewcamRemoveCamera");
    refs.remove.setAttribute("aria-label", t("brewcamRemoveCameraLabel", { number }));
    refs.remove.hidden = slots.length < 2;
    refs.cameraLabel.textContent = t("brewcamCameraLabel");
    slot.wifi.root.hidden = refs.camera.value !== NETWORK_CAMERA;
    slot.wifi.render(on || slot.previewStarting);
    const saved = savedCamera(slot);
    refs.savedFields.hidden = !saved;
    refs.autoShare.checked = saved?.autoShare ?? false;
    refs.autoShareLabel.textContent = t("brewcamWifiAutoShare");
    refs.autoShareHint.textContent = t("brewcamWifiAutoShareHint");
    refs.forget.textContent = t("brewcamWifiForget");
    refs.forget.disabled = slot.previewStarting;
    refs.batchStatus.textContent = batchText(slot);
    refs.chooseBatch.textContent = t("chooseBatch");
    refs.chooseBatch.hidden = !slot.sessionId;
    refs.video.hidden = !live;
    refs.video.setAttribute("aria-label", t("brewcamVideoLabelNumber", { number }));
    refs.start.textContent = t("brewcamStart");
    refs.start.disabled = slot.previewStarting;
    refs.stop.textContent = t("brewcamStop");
    refs.start.hidden = on;
    refs.stop.hidden = !on && !slot.previewStarting;
    refs.stop.disabled = slot.starting;
    refs.message.textContent = slot.errorKey ? `${t(slot.errorKey)}${slot.errorDetail ? ` (${slot.errorDetail})` : ""}`
      : slot.previewStarting ? t("brewcamWifiConnecting") : "";
    refs.share.textContent = t("brewcamShare");
    refs.stopShare.textContent = t("brewcamStopShare");
    refs.share.disabled = !live || !slot.cameraKey || !batchNames || busy;
    refs.stopShare.hidden = !slot.sessionId;
    refs.camera.disabled = busy || slot.previewStarting || slot.reconnecting;
    // Nobody can be waiting for a camera without a batch.
    refs.shareStatus.textContent =
      slot.shareKey === "brewcamWaitingViewer" && !slot.batchName ? "" : shareText(slot);
    renderTimelapse(slot);
  }

  function renderTimelapse(slot) {
    const { refs } = slot;
    const on = timelapseCameras.has(slot.cameraKey);
    refs.timelapse.hidden = !slot.cameraKey;
    refs.timelapseSwitch.checked = on;
    refs.timelapseLabel.textContent = t("brewcamTimelapse");
    refs.timelapseHint.textContent = t("brewcamTimelapseHint");
    refs.timelapseStatus.textContent = !on ? ""
      : !slot.sessionId ? t("brewcamTimelapseNotShared")
      : !slot.batchName ? t("brewcamTimelapseNoBatch")
      : slot.pictureKey ? t(slot.pictureKey, { time: formatTime(slot.nextPictureAt) })
      : "";
  }

  // Replaces the picture that was planned, if any. Pictures are only taken for a batch.
  function planPicture(slot, delay, key = "") {
    clearTimeout(slot.pictureTimer);
    slot.pictureTimer = null;
    slot.pictureRun++;
    slot.pictureKey = key;
    slot.nextPictureAt = Date.now() + delay;
    if (slot.sessionId && slot.batchName && timelapseCameras.has(slot.cameraKey)) {
      slot.pictureTimer = setTimeout(() => sendPicture(slot), delay);
    }
    renderTimelapse(slot);
  }

  async function sendPicture(slot) {
    const { sessionId, pictureRun } = slot;
    let delay = PICTURE_RETRY_MS;
    let key = "brewcamTimelapseDark";
    try {
      const picture = await takePicture(slot.stream.getVideoTracks()[0]);
      if (slot.pictureRun !== pictureRun) return;
      if (picture) {
        const seconds = await invoke("brewcam_picture", { sessionId, picture });
        delay = Math.min(Math.max(seconds * 1000, 60_000), MAX_PICTURE_WAIT_MS);
        key = "brewcamTimelapseNext";
      }
    } catch (error) {
      console.warn("Could not save a timelapse picture; trying again later:", error);
      key = "brewcamTimelapseFailed";
      // The batch may be finished, which is not signaled.
      void pollOffer(slot);
    }
    // Something else, such as another batch, may have planned the next picture in the meantime.
    if (slot.pictureRun === pictureRun) planPicture(slot, delay, key);
  }

  function render() {
    for (const slot of slots) {
      fillCameraSelect(slot);
      renderSlot(slot);
    }
    tabs.hidden = slots.length < 2;
    tabs.setAttribute("aria-label", t("brewcamTabsLabel"));
    addButton.textContent = t("brewcamAddCamera");
    addButton.disabled = slots.length >= MAX_CAMERAS;
    limitHint.textContent = t("brewcamCameraLimit", { count: MAX_CAMERAS });
    renderBadge();
  }

  function shareText(slot) {
    const count = [...slot.viewers.values()].filter((viewer) => viewer.connected).length;
    const text = t(slot.shareKey);
    return count ? `${t("brewcamViewers", { count, max: MAX_VIEWERS })} ${text}` : text;
  }

  // A problem with one viewer is only shown when nobody else is watching.
  function showViewers(slot, emptyKey) {
    const viewers = [...slot.viewers.values()];
    const connected = viewers.filter((viewer) => viewer.connected);
    setShareStatus(slot, connected.some((viewer) => viewer.relayTimer) ? "brewcamConnectedRelay"
      : connected.length ? "brewcamConnected"
      : viewers.length ? "brewcamConnecting"
      : emptyKey);
  }

  function setShareStatus(slot, key) {
    slot.shareKey = key;
    renderSlot(slot);
  }

  function closeNetworkPeer(slot) {
    clearInterval(slot.watchTimer);
    slot.previewAbort?.abort();
    slot.previewAbort = null;
    if (slot.networkPeer) {
      slot.networkPeer.onconnectionstatechange = null;
      slot.networkPeer.close();
    }
    slot.networkPeer = null;
  }

  function stopStream(slot, clearError = true) {
    slot.wifi.clearPassword();
    slot.previewGeneration++;
    slot.previewStarting = false;
    slot.reconnecting = false;
    stopAutoShare(slot);
    clearTimeout(slot.reconnectTimer);
    closeNetworkPeer(slot);
    const bridgeId = slot.bridgeId;
    slot.bridgeId = null;
    if (bridgeId) {
      void invoke("stop_camera_bridge", { id: bridgeId })
        .catch(() => console.error("Could not stop the local camera bridge."));
    }
    if (slot.stream) {
      for (const track of slot.stream.getTracks()) track.stop();
    }
    slot.stream = null;
    slot.cameraName = "";
    slot.cameraKey = "";
    slot.refs.video.srcObject = null;
    if (clearError) slot.errorKey = "";
    if (clearError) slot.errorDetail = "";
    renderSlot(slot);
    renderBadge();
  }

  function closeViewer(slot, viewer) {
    clearTimeout(viewer.relayTimer);
    viewer.connected = false;
    if (viewer.peer) {
      viewer.peer.onconnectionstatechange = null;
      viewer.peer.close();
    }
    if (slot.viewers.get(viewer.id) === viewer) slot.viewers.delete(viewer.id);
  }

  function closeViewers(slot) {
    for (const viewer of [...slot.viewers.values()]) closeViewer(slot, viewer);
  }

  // Gives the place back to Batchlogg. If that fails, the next check finds the viewer and tries again.
  function releaseViewer(slot, viewerId) {
    invoke("brewcam_release_viewer", { sessionId: slot.sessionId, viewerId })
      .catch((error) => {
        console.warn("Could not release a BrewCam viewer:", error);
        planPoll(slot, OFFER_POLL_MS);
      });
  }

  function dropViewer(slot, viewer, emptyKey) {
    if (slot.viewers.get(viewer.id) !== viewer) return;
    closeViewer(slot, viewer);
    if (slot.sessionId) releaseViewer(slot, viewer.id);
    showViewers(slot, emptyKey);
  }

  function clearTimers(slot) {
    if (slot.pollTimer) clearTimeout(slot.pollTimer);
    slot.pollTimer = null;
  }

  async function stopShare(slot, statusKey = "brewcamNotSharing") {
    const generation = ++slot.generation;
    slot.starting = false;
    stopAutoShare(slot);
    const sessionId = slot.sessionId;
    clearTimers(slot);
    leaveSignals(slot);
    slot.sessionId = null;
    slot.batchName = undefined;
    planPicture(slot, 0);
    slot.polling = false;
    closeViewers(slot);
    setShareStatus(slot, statusKey);
    if (!sessionId) return;
    void loadBatches();
    try {
      await invoke("brewcam_stop", { sessionId });
    } catch (error) {
      console.error("Could not stop BrewCam session:", error);
      if (slot.generation === generation) setShareStatus(slot, "brewcamShareStopFailed");
    }
  }

  // A share also ends when the PC has been asleep. A camera that shares by itself does so again.
  async function endShare(slot, error) {
    const again = error === "brewcamUnavailable" && savedCamera(slot)?.autoShare;
    await stopShare(slot, "brewcamShareFailed");
    if (!again || !slot.stream || slot.sessionId) return;
    slot.autoSharing = true;
    planAutoShare(slot, AUTO_SHARE_RETRY_MS);
  }

  function stopAutoShare(slot) {
    slot.autoSharing = false;
    clearTimeout(slot.autoShareTimer);
  }

  function planAutoShare(slot, delay) {
    clearTimeout(slot.autoShareTimer);
    if (slot.autoSharing) slot.autoShareTimer = setTimeout(() => void shareAutomatically(slot), delay);
  }

  // The PC may just have started, so Batchlogg cannot always be reached yet.
  async function shareAutomatically(slot) {
    if (!slot.autoSharing) return;
    if (!batchNames) await loadBatches();
    if (slot.autoSharing && !slot.reconnecting) await startShare(slot);
    planAutoShare(slot, AUTO_SHARE_RETRY_MS);
  }

  async function identifyCamera(slot, stream, cameraId) {
    void loadBatches();
    const cameraKey = await makeCameraKey(installId, cameraId);
    if (slot.stream !== stream) return;
    slot.cameraKey = cameraKey;
    renderSlot(slot);
  }

  async function startPreview(slot) {
    if (slot.previewStarting) return;
    if (slot.refs.camera.value === NETWORK_CAMERA || savedCamera(slot)) return startNetworkPreview(slot);
    slot.errorDetail = "";
    if (!navigator.mediaDevices?.getUserMedia) {
      slot.errorKey = "brewcamUnavailable";
      renderSlot(slot);
      return;
    }
    let selectedId = slot.refs.camera.value;
    if (cameraInUse(selectedId, slot)) {
      slot.errorKey = "brewcamCameraInUse";
      renderSlot(slot);
      return;
    }
    // "Default camera" picks one that no other slot is showing, once cameras are known.
    if (!selectedId) selectedId = cameras.find((camera) => camera.deviceId && !cameraInUse(camera.deviceId, slot))?.deviceId ?? "";
    if (slot.sessionId) void stopShare(slot);
    stopStream(slot, false);
    try {
      const stream = await openCamera(selectedId);
      const deviceId = stream.getVideoTracks()[0]?.getSettings().deviceId ?? "";
      if (!slots.includes(slot) || cameraInUse(deviceId, slot)) {
        for (const track of stream.getTracks()) track.stop();
        if (slots.includes(slot)) {
          slot.errorKey = "brewcamCameraInUse";
          renderSlot(slot);
        }
        return;
      }
      slot.stream = stream;
      slot.deviceId = deviceId;
      slot.errorKey = "";
      stream.getVideoTracks()[0]?.addEventListener("ended", () => {
        if (slot.stream !== stream) return;
        slot.errorKey = "brewcamCameraUnavailable";
        void stopShare(slot);
        stopStream(slot, false);
      });
      slot.refs.video.srcObject = stream;
      await slot.refs.video.play().catch(() => {});
      await refreshCameras();
      await identifyCamera(slot, stream, deviceId);
    } catch (error) {
      stopStream(slot, false);
      slot.errorKey = CAMERA_ERRORS[error?.name] ?? "brewcamStartFailed";
      if (!CAMERA_ERRORS[error?.name]) console.error("BrewCam camera preview failed:", error);
    }
    renderSlot(slot);
    renderBadge();
  }

  /** Shows the video of an open camera. Resolves to null when the camera was stopped in the meantime. */
  async function showNetworkCamera(slot, opened, generation) {
    const current = () => slot.previewGeneration === generation && slots.includes(slot);
    const peer = new RTCPeerConnection({ iceServers: [] });
    slot.networkPeer = peer;
    peer.addTransceiver("video", { direction: "recvonly" });
    const received = new Promise((resolve, reject) => {
      peer.ontrack = (event) => {
        if (event.track.kind === "video") resolve(event.streams[0] ?? new MediaStream([event.track]));
      };
      peer.onconnectionstatechange = () => {
        if (peer.connectionState !== "failed" && peer.connectionState !== "closed") return;
        reject(new Error("Local camera connection failed."));
        networkCameraLost(slot, peer);
      };
    });
    void received.catch(() => {});
    await peer.setLocalDescription(await peer.createOffer());
    await waitForIceGathering(peer, false);
    if (!current()) return null;
    const abort = new AbortController();
    slot.previewAbort = abort;
    const timer = setTimeout(() => abort.abort(), 20_000);
    const aborted = new Promise((_, reject) => {
      abort.signal.addEventListener("abort", () => reject(new Error("Local camera connection timed out.")), { once: true });
    });
    void aborted.catch(() => {});
    let stream;
    try {
      const answer = await Promise.race([
        invoke("camera_bridge_offer", { id: opened.id, offer: peer.localDescription.sdp }),
        aborted,
      ]);
      await peer.setRemoteDescription({ type: "answer", sdp: answer });
      stream = await Promise.race([received, aborted]);
    } finally {
      clearTimeout(timer);
    }
    if (!current()) return null;
    slot.previewAbort = null;
    slot.stream = stream;
    const [track] = stream.getVideoTracks();
    track?.addEventListener("ended", () => networkCameraLost(slot, peer));
    slot.refs.video.srcObject = stream;
    await slot.refs.video.play().catch(() => {});
    watchNetworkCamera(slot, peer);
    await identifyCamera(slot, stream, opened.identity);
    return stream;
  }

  // A camera that loses its power or network can go quiet without the connection being closed.
  function watchNetworkCamera(slot, peer) {
    clearInterval(slot.watchTimer);
    let frames = -1;
    let silent = 0;
    slot.watchTimer = setInterval(async () => {
      let received = 0;
      try {
        (await peer.getStats()).forEach((report) => {
          if (report.type === "inbound-rtp" && report.kind === "video") received += report.framesReceived ?? 0;
        });
      } catch {
        return;
      }
      silent = received === frames ? silent + 1 : 0;
      frames = received;
      if (silent >= MAX_SILENT_CHECKS) networkCameraLost(slot, peer);
    }, WATCH_MS);
  }

  // The share stays open while the camera is tried again, so its viewers and batch are kept.
  function networkCameraLost(slot, peer) {
    if (slot.networkPeer !== peer || !slot.stream || slot.reconnecting) return;
    slot.reconnects = 0;
    slot.loginFailures = 0;
    planReconnect(slot);
  }

  function planReconnect(slot) {
    closeNetworkPeer(slot);
    slot.reconnecting = true;
    slot.errorKey = "brewcamReconnecting";
    slot.errorDetail = "";
    const delay = RECONNECT_MS[Math.min(slot.reconnects++, RECONNECT_MS.length - 1)];
    clearTimeout(slot.reconnectTimer);
    slot.reconnectTimer = setTimeout(() => void reconnect(slot), delay);
    renderSlot(slot);
    renderBadge();
  }

  async function reconnect(slot) {
    const generation = slot.previewGeneration;
    const current = () => slot.previewGeneration === generation && slots.includes(slot);
    try {
      const opened = slot.bridgeId
        ? await invoke("reopen_camera", { id: slot.bridgeId })
        : await invoke("open_camera", { camera: { kind: "saved", id: slot.deviceId.slice(SAVED_CAMERA.length) } });
      if (!current()) return void closeBridge(opened.id);
      slot.bridgeId = opened.id;
      slot.loginFailures = 0;
      const stream = await showNetworkCamera(slot, opened, generation);
      if (!stream) return;
      slot.reconnecting = false;
      slot.errorKey = "";
      for (const viewer of slot.viewers.values()) {
        for (const sender of viewer.peer?.getSenders() ?? []) {
          sender.replaceTrack(stream.getVideoTracks()[0])
            .catch((error) => console.warn("Could not give a viewer the new video:", error));
        }
      }
      if (slot.pictureKey === "brewcamTimelapseFailed") planPicture(slot, FIRST_PICTURE_MS);
      planAutoShare(slot, 0);
      renderSlot(slot);
      renderBadge();
    } catch (error) {
      if (!current()) return;
      if (error === "cameraLoginFailed") slot.loginFailures++;
      if (slot.loginFailures >= MAX_LOGIN_FAILURES || FINAL_NETWORK_ERRORS.includes(error)) {
        slot.errorKey = NETWORK_ERRORS[error] ?? "brewcamNetworkFailed";
        if (slot.sessionId) void stopShare(slot);
        stopStream(slot, false);
      } else planReconnect(slot);
    }
  }

  function closeBridge(id) {
    return invoke("stop_camera_bridge", { id }).catch(() => console.error("Could not stop the local camera bridge."));
  }

  async function startNetworkPreview(slot) {
    const { value } = slot.refs.camera;
    const saved = savedCamera(slot);
    const choice = saved
      ? { camera: { kind: "saved", id: saved.id }, name: saved.name, remember: false }
      : slot.wifi.choice();
    slot.wifi.clearPassword();
    slot.errorDetail = "";
    if (!choice || (saved && cameraInUse(value, slot))) {
      slot.errorKey = choice ? "brewcamCameraInUse" : "brewcamWifiChooseFirst";
      stopAutoShare(slot);
      renderSlot(slot);
      return;
    }
    const { autoSharing } = slot;
    const previousGeneration = slot.previewGeneration;
    if (slot.sessionId) await stopShare(slot);
    if (slot.previewGeneration !== previousGeneration || !slots.includes(slot)) return;
    stopStream(slot);
    slot.autoSharing = autoSharing;
    const generation = slot.previewGeneration;
    const current = () => slot.previewGeneration === generation && slots.includes(slot);
    slot.previewStarting = true;
    slot.deviceId = value;
    renderSlot(slot);
    let opened;
    try {
      opened = await invoke("open_camera", { camera: choice.camera });
      if (!current()) return void closeBridge(opened.id);
      slot.bridgeId = opened.id;
      if (!await showNetworkCamera(slot, opened, generation)) return;
      slot.previewStarting = false;
      slot.cameraName = choice.name;
      if (choice.remember) await rememberCamera(slot, choice.name, current);
      if (!current()) return;
      renderSlot(slot);
      renderBadge();
      planAutoShare(slot, 0);
    } catch (error) {
      if (!current()) return;
      slot.previewStarting = false;
      // The PC may just have started, before the camera or the network was ready.
      if (slot.autoSharing && !FINAL_NETWORK_ERRORS.includes(error) && error !== "cameraLoginFailed") {
        slot.reconnects = 0;
        slot.loginFailures = 0;
        slot.cameraName = choice.name;
        planReconnect(slot);
        return;
      }
      slot.errorKey = NETWORK_ERRORS[error] ??
        (!opened ? "brewcamNetworkBridgeFailed"
          : opened.codec !== null && opened.codec !== "H264" ? "brewcamWifiWrongFormat"
          : "brewcamNetworkFailed");
      if (["TypeError", "NotSupportedError", "InvalidStateError", "OperationError", "NotAllowedError"].includes(error?.name)) {
        slot.errorDetail = error.name;
      }
      stopStream(slot, false);
    }
  }

  async function loadSaved() {
    try {
      savedCameras = await invoke("saved_cameras");
    } catch (error) {
      console.error("Could not load the saved cameras:", error);
    }
    for (const slot of slots) {
      fillCameraSelect(slot);
      renderSlot(slot);
    }
  }

  async function rememberCamera(slot, name, current) {
    try {
      const { id } = await invoke("remember_camera", {
        id: slot.bridgeId,
        name: name || t("brewcamNetworkName", { number: slots.indexOf(slot) + 1 }),
      });
      if (current()) {
        slot.deviceId = SAVED_CAMERA + id;
        slot.wifi.reset();
      }
      await loadSaved();
    } catch (error) {
      console.error("Could not save the camera:", error);
      if (current()) slot.errorKey = "brewcamWifiNotRemembered";
    }
  }

  async function setAutoShare(slot, autoShare) {
    const saved = savedCamera(slot);
    if (!saved) return;
    try {
      await invoke("set_camera_auto_share", { id: saved.id, autoShare });
      if (!autoShare) stopAutoShare(slot);
    } catch (error) {
      console.error("Could not change the saved camera:", error);
      slot.errorKey = "brewcamWifiSavedProblem";
    }
    await loadSaved();
  }

  // The video goes on until it is stopped.
  async function forgetCamera(slot) {
    const saved = savedCamera(slot);
    if (!saved) return;
    try {
      await invoke("forget_camera", { id: saved.id });
      for (const other of slots) {
        if (other.deviceId !== SAVED_CAMERA + saved.id) continue;
        if (other.stream) {
          stopAutoShare(other);
          other.deviceId = NETWORK_CAMERA;
        } else if (other.reconnecting) stopStream(other);
      }
    } catch (error) {
      console.error("Could not forget the camera:", error);
      slot.errorKey = "brewcamWifiSavedProblem";
    }
    await loadSaved();
  }

  /** Loads the saved cameras and starts the ones that share by themselves, once for each sign-in. */
  async function startSaved() {
    if (!networkCameras || savedStarted) return;
    savedStarted = true;
    await loadSaved();
    for (const saved of savedCameras.filter((camera) => camera.autoShare)) {
      const value = SAVED_CAMERA + saved.id;
      const slot = slots.find((other) => !isOn(other) && !other.previewStarting && !other.refs.camera.value) ?? addSlot();
      if (!slot) break;
      slot.refs.camera.value = value;
      slot.autoSharing = true;
      void startNetworkPreview(slot);
    }
  }

  function watchRelay(slot, viewer) {
    usesRelay(viewer.peer)
      .then(async (relayed) => {
        if (!relayed || slot.viewers.get(viewer.id) !== viewer || viewer.relayTimer) return;
        viewer.relayTimer = setTimeout(() => dropViewer(slot, viewer, "brewcamRelayLimit"), RELAY_VIEW_LIMIT_MS);
        showViewers(slot);
        await capRelayBitrate(viewer.peer);
      })
      .catch((error) => console.warn("Could not apply BrewCam relay limits:", error));
  }

  async function connectViewer(slot, viewerId, offer) {
    const viewer = { id: viewerId, peer: null, connected: false, relayTimer: null };
    const current = () => slot.viewers.get(viewerId) === viewer;
    const { sessionId } = slot;
    slot.viewers.set(viewerId, viewer);
    showViewers(slot);
    try {
      const { configuration, relay } = await loadRtcConfiguration(invoke);
      if (!current()) return;
      const peer = new RTCPeerConnection(configuration);
      viewer.peer = peer;
      for (const track of slot.stream.getVideoTracks()) peer.addTrack(track, slot.stream);
      peer.onconnectionstatechange = () => {
        if (peer.connectionState === "connected") {
          viewer.connected = true;
          showViewers(slot);
          watchRelay(slot, viewer);
        } else if (peer.connectionState === "failed") {
          dropViewer(slot, viewer, viewer.connected ? "brewcamWaitingViewer" : "brewcamDirectFailed");
        }
      };
      await peer.setRemoteDescription(offer);
      await peer.setLocalDescription(await peer.createAnswer());
      await waitForIceGathering(peer, relay);
      if (!current()) return;
      await invoke("brewcam_answer", { sessionId, viewerId, answer: peer.localDescription.toJSON() });
    } catch (error) {
      if (!current()) return;
      console.error("Could not negotiate BrewCam connection:", error);
      dropViewer(slot, viewer, "brewcamDirectFailed");
    }
  }

  function planPoll(slot, delay) {
    clearTimers(slot);
    if (slot.sessionId) slot.pollTimer = setTimeout(() => pollOffer(slot), delay);
  }

  // Batchlogg has something for this camera, or can no longer say so.
  function onSignal({ topic, type }) {
    const slot = slots.find((other) => other.signalTopic === topic);
    if (!slot) return;
    if (type !== "check") slot.signaled = type === "up";
    void pollOffer(slot);
  }

  function followSignals(slot, access) {
    slot.signaled = false;
    slot.signalTopic = access?.topic ?? null;
    if (access) signalWorker?.postMessage({ follow: access });
  }

  function leaveSignals(slot) {
    if (slot.signalTopic) signalWorker?.postMessage({ leave: slot.signalTopic });
    followSignals(slot, null);
  }

  async function pollOffer(slot) {
    const sessionId = slot.sessionId;
    if (!sessionId) return;
    if (slot.polling) {
      // What this is about may not be in the answer that is on its way.
      slot.pollAgain = true;
      return;
    }
    slot.polling = true;
    slot.pollAgain = false;
    clearTimers(slot);
    // Someone who joins while Batchlogg is answering is not in the answer yet.
    const known = [...slot.viewers.values()];
    try {
      const result = await invoke("brewcam_offer", { sessionId, signaled: slot.signaled });
      if (slot.sessionId !== sessionId) return;
      slot.offerPollFailed = false;
      if (slot.batchName !== result.batchName) {
        slot.batchName = result.batchName;
        planPicture(slot, FIRST_PICTURE_MS);
        renderSlot(slot);
      }
      const listed = new Map((result.viewers ?? []).map((viewer) => [viewer.viewerId, viewer.offer]));
      // These viewers left, or the camera was moved to another batch.
      const left = known.filter((viewer) => !listed.has(viewer.id) && slot.viewers.get(viewer.id) === viewer);
      for (const viewer of left) closeViewer(slot, viewer);
      if (left.length) showViewers(slot, "brewcamWaitingViewer");
      for (const [viewerId, offer] of listed) {
        if (slot.viewers.has(viewerId)) continue;
        if (offer) void connectViewer(slot, viewerId, offer);
        else releaseViewer(slot, viewerId);
      }
    } catch (error) {
      if (slot.sessionId !== sessionId) return;
      if (shareEnded(error)) {
        console.error("BrewCam share is no longer available:", error);
        await endShare(slot, error);
      } else if (!slot.offerPollFailed) {
        console.warn("BrewCam offer polling interrupted; retrying:", error);
        slot.offerPollFailed = true;
      }
    } finally {
      if (slot.sessionId === sessionId) {
        slot.polling = false;
        planPoll(slot, slot.offerPollFailed ? OFFER_RETRY_MS
          : slot.pollAgain ? 0
          : slot.signaled && !slot.viewers.size ? SIGNALED_POLL_MS : OFFER_POLL_MS);
      }
    }
  }

  async function startShare(slot) {
    if (slot.starting || slot.sessionId || slot.reconnecting) return;
    if (!slot.stream) return setShareStatus(slot, "brewcamCameraRequired");
    if (!slot.cameraKey || !batchNames) return;
    if (slots.some((other) => other !== slot && other.cameraKey === slot.cameraKey && (other.sessionId || other.starting))) {
      return setShareStatus(slot, "brewcamCameraInUse");
    }
    const generation = ++slot.generation;
    slot.starting = true;
    renderSlot(slot);
    try {
      const cameraName = (slot.networkPeer
        ? slot.cameraName || t("brewcamNetworkName", { number: slots.indexOf(slot) + 1 })
        : slot.refs.camera.selectedOptions[0]?.textContent || t("brewcamDefaultCamera"))
        .trim().replace(/\s+/g, " ").slice(0, 80);
      const { sessionId, signal } = await invoke("brewcam_start", {
        cameraName,
        cameraKey: slot.cameraKey,
      });
      slot.sharedName = cameraName;
      if (generation !== slot.generation || !slots.includes(slot)) {
        await invoke("brewcam_stop", { sessionId }).catch((error) => {
          console.error("Could not stop an abandoned BrewCam session:", error);
        });
        return;
      }
      slot.sessionId = sessionId;
      slot.starting = false;
      stopAutoShare(slot);
      slot.offerPollFailed = false;
      setShareStatus(slot, "brewcamWaitingViewer");
      followSignals(slot, signal);
      void pollOffer(slot);
    } catch (error) {
      console.error("Could not start BrewCam sharing:", error);
      if (generation === slot.generation) {
        if (error === "signedOut" || error === "requiresPro" || error === "restricted") stopAutoShare(slot);
        setShareStatus(slot, "brewcamShareFailed");
      }
    } finally {
      if (generation === slot.generation) {
        slot.starting = false;
        renderSlot(slot);
      }
    }
  }

  function addSlot() {
    if (slots.length >= MAX_CAMERAS) return null;
    const slot = {
      id: crypto.randomUUID(),
      stream: null,
      deviceId: "",
      cameraKey: "",
      // The batch it is shared with: undefined until Batchlogg has answered, null when there is none.
      batchName: undefined,
      sessionId: null,
      starting: false,
      generation: 0,
      viewers: new Map(),
      polling: false,
      pollAgain: false,
      pollTimer: null,
      signalTopic: null,
      // Batchlogg can tell this camera when there is something to ask for.
      signaled: false,
      pictureTimer: null,
      pictureRun: 0,
      pictureKey: "",
      nextPictureAt: 0,
      cameraName: "",
      previewGeneration: 0,
      previewStarting: false,
      previewAbort: null,
      bridgeId: null,
      networkPeer: null,
      watchTimer: null,
      // The Wi-Fi camera was lost, or has not answered yet, and is tried again.
      reconnecting: false,
      reconnectTimer: null,
      reconnects: 0,
      loginFailures: 0,
      // Share as soon as it is possible, without anyone asking.
      autoSharing: false,
      autoShareTimer: null,
      errorKey: "",
      errorDetail: "",
      shareKey: "brewcamNotSharing",
    };
    const item = element("div", "brewcam-slot");
    item.id = `brewcam-panel-${slot.id}`;
    item.setAttribute("role", "tabpanel");
    item.setAttribute("aria-labelledby", `brewcam-tab-${slot.id}`);
    const tab = element("button");
    tab.type = "button";
    tab.id = `brewcam-tab-${slot.id}`;
    tab.setAttribute("role", "tab");
    tab.setAttribute("aria-controls", item.id);
    const tabDot = element("span", "brewcam-tab-dot");
    const tabName = element("span", "brewcam-tab-name");
    tab.append(tabDot, tabName);
    const head = element("div", "card-head");
    const title = element("h4");
    const headActions = element("div", "device-badges");
    const status = element("span", "badge badge-idle");
    const remove = element("button", "text-button");
    remove.type = "button";
    headActions.append(status, remove);
    head.append(title, headActions);

    const cameraLabel = element("label", "address-label");
    const camera = element("select");
    camera.id = `brewcam-camera-${slot.id}`;
    cameraLabel.htmlFor = camera.id;
    slot.wifi = createWifiFields({ id: slot.id, t, invoke });
    const savedFields = element("div", "wifi-camera");
    const autoShareToggle = element("label", "setting-toggle");
    const autoShare = element("input");
    autoShare.type = "checkbox";
    const autoShareLabel = element("span");
    autoShareToggle.append(autoShare, autoShareLabel);
    const autoShareHint = element("p", "hint");
    autoShareHint.id = `brewcam-auto-share-hint-${slot.id}`;
    autoShare.setAttribute("aria-describedby", autoShareHint.id);
    const forget = element("button", "text-button");
    forget.type = "button";
    savedFields.append(autoShareToggle, autoShareHint, forget);

    const video = element("video", "brewcam-video");
    video.autoplay = true;
    video.muted = true;
    video.playsInline = true;
    video.hidden = true;

    const previewActions = element("div", "brewcam-actions");
    const start = element("button", "button-secondary");
    const stop = element("button", "button-secondary");
    start.type = stop.type = "button";
    previewActions.append(start, stop);
    const message = element("p", "hint");
    message.setAttribute("role", "status");
    message.setAttribute("aria-live", "polite");

    const batchStatus = element("p", "hint");
    batchStatus.setAttribute("role", "status");
    batchStatus.setAttribute("aria-live", "polite");
    const shareActions = element("div", "brewcam-actions");
    const share = element("button", "button-secondary");
    const stopShareButton = element("button", "button-secondary");
    share.type = stopShareButton.type = "button";
    const chooseBatch = element("button", "text-button");
    chooseBatch.type = "button";
    shareActions.append(share, stopShareButton, chooseBatch);
    const shareStatus = element("p", "hint");
    shareStatus.setAttribute("role", "status");
    shareStatus.setAttribute("aria-live", "polite");

    const timelapse = element("div", "brewcam-timelapse");
    const timelapseToggle = element("label", "setting-toggle");
    const timelapseSwitch = element("input");
    timelapseSwitch.type = "checkbox";
    const timelapseLabel = element("span");
    timelapseToggle.append(timelapseSwitch, timelapseLabel);
    const timelapseHint = element("p", "hint");
    timelapseHint.id = `brewcam-timelapse-hint-${slot.id}`;
    timelapseSwitch.setAttribute("aria-describedby", timelapseHint.id);
    const timelapseStatus = element("p", "hint");
    timelapseStatus.setAttribute("role", "status");
    timelapse.append(timelapseToggle, timelapseHint, timelapseStatus);

    item.append(head, cameraLabel, camera, slot.wifi.root, savedFields, video, previewActions, message, batchStatus, shareActions, shareStatus, timelapse);
    slot.refs = {
      item, tab, tabName, title, status, remove, cameraLabel, camera, batchStatus, chooseBatch, video,
      start, stop, message, share, stopShare: stopShareButton, shareStatus,
      savedFields, autoShare, autoShareLabel, autoShareHint, forget,
      timelapse, timelapseSwitch, timelapseLabel, timelapseHint, timelapseStatus,
    };

    start.addEventListener("click", () => startPreview(slot));
    stop.addEventListener("click", () => {
      void stopShare(slot);
      stopStream(slot);
    });
    camera.addEventListener("change", () => {
      const network = camera.value === NETWORK_CAMERA;
      if (slot.stream && (network || savedCamera(slot))) {
        void stopShare(slot);
        const { value } = camera;
        stopStream(slot);
        camera.value = value;
        renderSlot(slot);
      } else if (slot.stream) startPreview(slot);
      else renderSlot(slot);
      if (network && !slot.wifi.searched) void slot.wifi.search();
    });
    chooseBatch.addEventListener("click", openBatchlogg);
    share.addEventListener("click", () => startShare(slot));
    stopShareButton.addEventListener("click", () => void stopShare(slot));
    timelapseSwitch.addEventListener("change", () => {
      if (timelapseSwitch.checked) timelapseCameras.add(slot.cameraKey);
      else timelapseCameras.delete(slot.cameraKey);
      planPicture(slot, FIRST_PICTURE_MS);
    });
    autoShare.addEventListener("change", () => void setAutoShare(slot, autoShare.checked));
    forget.addEventListener("click", () => void forgetCamera(slot));
    remove.addEventListener("click", () => removeSlot(slot));
    tab.addEventListener("click", () => selectSlot(slot));
    tab.addEventListener("keydown", (event) => {
      const last = slots.length - 1;
      const index = slots.indexOf(slot);
      const next = {
        ArrowRight: index === last ? 0 : index + 1,
        ArrowLeft: index === 0 ? last : index - 1,
        Home: 0,
        End: last,
      }[event.key];
      if (next === undefined) return;
      event.preventDefault();
      selectSlot(slots[next]);
      slots[next].refs.tab.focus();
    });

    slots.push(slot);
    selected = slot;
    list.append(item);
    tabs.append(tab);
    render();
    return slot;
  }

  function removeSlot(slot) {
    if (slots.length < 2) return;
    void stopShare(slot);
    stopStream(slot);
    const index = slots.indexOf(slot);
    slots.splice(index, 1);
    slot.refs.item.remove();
    slot.refs.tab.remove();
    if (selected === slot) selected = slots[Math.min(index, slots.length - 1)];
    render();
    addButton.focus();
  }

  /** Batches and saved cameras belong to the signed-in account, so they are asked for again after the next sign-in. */
  function forgetBatches() {
    batchNames = null;
    savedCameras = [];
    savedStarted = false;
    for (const slot of slots) {
      slot.wifi.reset();
      fillCameraSelect(slot);
      renderSlot(slot);
    }
  }

  async function stopAll() {
    await Promise.all(slots.map((slot) => stopShare(slot)));
    for (const slot of slots) stopStream(slot);
  }

  /** Preview-only cameras stop when the window is hidden; shared cameras keep streaming. */
  function stopPreviewsOnly() {
    for (const slot of slots) {
      if (isOn(slot) && !slot.sessionId && !slot.starting && !slot.autoSharing) stopStream(slot);
    }
  }

  function releaseAll() {
    for (const slot of slots) {
      clearTimeout(slot.pictureTimer);
      stopStream(slot);
      closeViewers(slot);
    }
  }

  signalWorker?.addEventListener("message", ({ data }) => onSignal(data));
  addButton.addEventListener("click", () => {
    const slot = addSlot();
    slot?.refs.camera.focus();
  });
  addSlot();
  void refreshCameras();
  navigator.mediaDevices?.addEventListener?.("devicechange", () => void refreshCameras());

  // For the tray menu.
  const sharedNames = () => slots.filter((slot) => slot.sessionId).map((slot) => slot.sharedName);

  return { sharedNames, render, loadBatches, startSaved, forgetBatches, stopAll, stopPreviewsOnly, releaseAll };
}
