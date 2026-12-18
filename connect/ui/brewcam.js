export const MAX_CAMERAS = 4;
const NETWORK_CAMERA = "__network_camera__";
const OFFER_POLL_MS = 1_500;
const HEARTBEAT_MS = 15_000;
const HEARTBEAT_RETRY_MS = 5_000;
const FALLBACK_RTC_CONFIGURATION = { iceServers: [{ urls: "stun:stun.l.google.com:19302" }] };
// Relayed video is metered, so it is capped well below the default bitrate.
const RELAY_MAX_BITRATE = 1_000_000;
// The web viewer ends relayed views after 30 minutes; this backstop also covers older or modified viewers.
const RELAY_VIEW_LIMIT_MS = 31 * 60_000;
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

function shareEnded(error) {
  return error === "brewcamUnavailable" || error === "signedOut" ||
    error === "requiresPro" || error === "restricted";
}

/** Each camera slot owns one local preview and at most one share session, direct or relayed. */
export function createBrewCam({ root, t, invoke, getBatches, networkCameras = false }) {
  const list = root.querySelector("#brewcam-slots");
  const addButton = root.querySelector("#brewcam-add");
  const limitHint = root.querySelector("#brewcam-limit");
  const badge = root.querySelector("#brewcam-status");
  const slots = [];
  let cameras = [];

  function cameraInUse(deviceId, except) {
    return Boolean(deviceId) && slots.some((slot) => slot !== except && slot.stream && slot.deviceId === deviceId);
  }

  function fillCameraSelect(slot) {
    const select = slot.refs.camera;
    const value = slot.stream ? slot.deviceId : select.value;
    select.replaceChildren(new Option(t("brewcamDefaultCamera"), ""));
    if (networkCameras) select.add(new Option(t("brewcamNetworkCamera"), NETWORK_CAMERA));
    for (const [index, camera] of cameras.entries()) {
      select.add(new Option(camera.label || t("brewcamCameraNumber", { number: index + 1 }), camera.deviceId));
    }
    select.value = (networkCameras && value === NETWORK_CAMERA) ||
      cameras.some((camera) => camera.deviceId === value) ? value : "";
  }

  function fillBatchSelect(slot) {
    const select = slot.refs.batch;
    const batches = getBatches();
    select.replaceChildren(new Option(t("brewcamChooseBatch"), ""));
    for (const batch of batches) select.add(new Option(batch.name, batch.id));
    if (!slot.sessionId && !batches.some((batch) => batch.id === slot.batchId)) slot.batchId = "";
    select.value = slot.batchId;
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
    const active = slots.filter((slot) => slot.stream).length;
    badge.textContent = active ? t("brewcamActiveCount", { count: active }) : t("brewcamStopped");
    badge.classList.toggle("badge-idle", !active);
    badge.classList.toggle("badge-wifi", Boolean(active));
  }

  function renderSlot(slot) {
    const { refs } = slot;
    const number = slots.indexOf(slot) + 1;
    const live = Boolean(slot.stream);
    const busy = Boolean(slot.sessionId) || slot.starting;
    refs.title.textContent = t("brewcamCameraNumber", { number });
    refs.status.textContent = t(live ? "brewcamLive" : "brewcamStopped");
    refs.status.classList.toggle("badge-idle", !live);
    refs.status.classList.toggle("badge-wifi", live);
    refs.remove.textContent = t("brewcamRemoveCamera");
    refs.remove.setAttribute("aria-label", t("brewcamRemoveCameraLabel", { number }));
    refs.remove.hidden = slots.length < 2;
    refs.cameraLabel.textContent = t("brewcamCameraLabel");
    const network = refs.camera.value === NETWORK_CAMERA;
    refs.networkFields.hidden = !network;
    refs.networkAddressLabel.textContent = t("brewcamNetworkAddress");
    refs.networkUserLabel.textContent = t("brewcamNetworkUsername");
    refs.networkPasswordLabel.textContent = t("brewcamNetworkPassword");
    refs.networkNotice.textContent = t("brewcamNetworkNotice");
    refs.networkAddress.disabled = live || slot.previewStarting;
    refs.networkUser.disabled = live || slot.previewStarting;
    refs.networkPassword.disabled = live || slot.previewStarting;
    refs.batchLabel.textContent = t("brewcamBatchLabel");
    refs.video.hidden = !live;
    refs.video.setAttribute("aria-label", t("brewcamVideoLabelNumber", { number }));
    refs.start.textContent = t("brewcamStart");
    refs.start.disabled = slot.previewStarting;
    refs.stop.textContent = t("brewcamStop");
    refs.start.hidden = live;
    refs.stop.hidden = !live && !slot.previewStarting;
    refs.stop.disabled = slot.starting;
    refs.message.textContent = slot.errorKey ? `${t(slot.errorKey)}${slot.errorDetail ? ` (${slot.errorDetail})` : ""}` : "";
    refs.share.textContent = t("brewcamShare");
    refs.stopShare.textContent = t("brewcamStopShare");
    refs.share.disabled = !live || !slot.batchId || busy;
    refs.stopShare.hidden = !slot.sessionId;
    refs.camera.disabled = busy || slot.previewStarting;
    refs.batch.disabled = busy;
    refs.shareStatus.textContent = t(slot.shareKey);
  }

  function render() {
    for (const slot of slots) {
      fillCameraSelect(slot);
      fillBatchSelect(slot);
      renderSlot(slot);
    }
    addButton.textContent = t("brewcamAddCamera");
    addButton.disabled = slots.length >= MAX_CAMERAS;
    limitHint.textContent = t("brewcamCameraLimit", { count: MAX_CAMERAS });
    renderBadge();
  }

  function setShareStatus(slot, key) {
    slot.shareKey = key;
    renderSlot(slot);
  }

  function stopStream(slot, clearError = true) {
    slot.refs.networkPassword.value = "";
    slot.previewGeneration++;
    slot.previewStarting = false;
    slot.previewAbort?.abort();
    slot.previewAbort = null;
    if (slot.networkPeer) slot.networkPeer.close();
    slot.networkPeer = null;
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
    slot.refs.video.srcObject = null;
    if (clearError) slot.errorKey = "";
    if (clearError) slot.errorDetail = "";
    renderSlot(slot);
    renderBadge();
  }

  function closePeer(slot) {
    if (slot.relayTimer) clearTimeout(slot.relayTimer);
    slot.relayTimer = null;
    if (!slot.peer) return;
    slot.peer.onconnectionstatechange = null;
    slot.peer.close();
    slot.peer = null;
    slot.viewerId = null;
  }

  function clearTimers(slot) {
    if (slot.pollTimer) clearInterval(slot.pollTimer);
    if (slot.heartbeatTimer) clearTimeout(slot.heartbeatTimer);
    slot.pollTimer = null;
    slot.heartbeatTimer = null;
  }

  async function stopShare(slot, statusKey = "brewcamNotSharing") {
    const generation = ++slot.generation;
    slot.starting = false;
    const sessionId = slot.sessionId;
    clearTimers(slot);
    slot.sessionId = null;
    slot.polling = false;
    closePeer(slot);
    setShareStatus(slot, statusKey);
    if (!sessionId) return;
    try {
      await invoke("brewcam_stop", { sessionId });
    } catch (error) {
      console.error("Could not stop BrewCam session:", error);
      if (slot.generation === generation) setShareStatus(slot, "brewcamShareStopFailed");
    }
  }

  async function startPreview(slot) {
    if (slot.previewStarting) return;
    if (slot.refs.camera.value === NETWORK_CAMERA) return startNetworkPreview(slot);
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
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: selectedId ? { deviceId: { exact: selectedId } } : true,
      });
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
    } catch (error) {
      stopStream(slot, false);
      slot.errorKey = CAMERA_ERRORS[error?.name] ?? "brewcamStartFailed";
      if (!CAMERA_ERRORS[error?.name]) console.error("BrewCam camera preview failed:", error);
    }
    renderSlot(slot);
    renderBadge();
  }

  async function startNetworkPreview(slot) {
    const address = slot.refs.networkAddress.value;
    const username = slot.refs.networkUser.value;
    const password = slot.refs.networkPassword.value;
    slot.refs.networkPassword.value = "";
    const previousGeneration = slot.previewGeneration;
    if (slot.sessionId) await stopShare(slot);
    if (slot.previewGeneration !== previousGeneration || !slots.includes(slot)) return;
    stopStream(slot, false);
    const generation = slot.previewGeneration;
    slot.previewStarting = true;
    slot.errorKey = "";
    slot.errorDetail = "";
    renderSlot(slot);
    let access;
    let peer;
    let abort;
    let timer;
    let failureKey = "brewcamNetworkBridgeFailed";
    try {
      access = await invoke("start_camera_bridge", {
        address,
        username,
        password,
      });
      if (slot.previewGeneration !== generation || !slots.includes(slot)) {
        await invoke("stop_camera_bridge", { id: access.id });
        return;
      }
      slot.bridgeId = access.id;
      failureKey = "brewcamNetworkHandshakeFailed";
      peer = new RTCPeerConnection({ iceServers: [] });
      slot.networkPeer = peer;
      peer.addTransceiver("video", { direction: "recvonly" });
      const received = new Promise((resolve, reject) => {
        peer.ontrack = (event) => {
          if (event.track.kind === "video") resolve(event.streams[0] ?? new MediaStream([event.track]));
        };
        peer.onconnectionstatechange = () => {
          if (peer.connectionState !== "failed") return;
          if (slot.stream) {
            slot.errorKey = "brewcamNetworkFailed";
            void stopShare(slot);
            stopStream(slot, false);
          } else reject(new Error("Local camera connection failed."));
        };
      });
      void received.catch(() => {});
      await peer.setLocalDescription(await peer.createOffer());
      await waitForIceGathering(peer, false);
      if (slot.previewGeneration !== generation || !slots.includes(slot)) return;
      abort = new AbortController();
      slot.previewAbort = abort;
      timer = setTimeout(() => abort.abort(), 20_000);
      const aborted = new Promise((_, reject) => {
        abort.signal.addEventListener("abort", () => reject(new Error("Local camera connection timed out.")), { once: true });
      });
      failureKey = "brewcamNetworkFailed";
      const answer = await Promise.race([
        invoke("camera_bridge_offer", { id: access.id, offer: peer.localDescription.sdp }),
        aborted,
      ]);
      await peer.setRemoteDescription({ type: "answer", sdp: answer });
      const stream = await Promise.race([received, aborted]);
      if (slot.previewGeneration !== generation || !slots.includes(slot)) return;
      slot.stream = stream;
      slot.deviceId = NETWORK_CAMERA;
      stream.getVideoTracks()[0]?.addEventListener("ended", () => {
        if (slot.stream !== stream) return;
        slot.errorKey = "brewcamNetworkFailed";
        void stopShare(slot);
        stopStream(slot, false);
      });
      slot.refs.video.srcObject = stream;
      await slot.refs.video.play().catch(() => {});
    } catch (error) {
      if (slot.previewGeneration === generation && slots.includes(slot)) {
        slot.errorKey = error === "cameraInvalidAddress" ? "brewcamNetworkInvalid" : failureKey;
        if (["TypeError", "NotSupportedError", "InvalidStateError", "OperationError", "NotAllowedError"].includes(error?.name)) {
          slot.errorDetail = error.name;
        }
        stopStream(slot, false);
      }
    } finally {
      clearTimeout(timer);
      if (slot.previewGeneration === generation) {
        slot.previewStarting = false;
        slot.previewAbort = null;
        renderSlot(slot);
        renderBadge();
      }
    }
  }

  function watchRelay(slot, peer) {
    usesRelay(peer)
      .then(async (relayed) => {
        if (!relayed || slot.peer !== peer || slot.relayTimer) return;
        setShareStatus(slot, "brewcamConnectedRelay");
        slot.relayTimer = setTimeout(() => {
          if (slot.peer !== peer) return;
          closePeer(slot);
          setShareStatus(slot, "brewcamRelayLimit");
        }, RELAY_VIEW_LIMIT_MS);
        await capRelayBitrate(peer);
      })
      .catch((error) => console.warn("Could not apply BrewCam relay limits:", error));
  }

  async function connectViewer(slot, offer, sessionId, viewerId) {
    const { configuration, relay } = await loadRtcConfiguration(invoke);
    if (slot.sessionId !== sessionId) return;
    const peer = new RTCPeerConnection(configuration);
    slot.peer = peer;
    slot.viewerId = viewerId;
    for (const track of slot.stream.getVideoTracks()) peer.addTrack(track, slot.stream);
    peer.onconnectionstatechange = () => {
      if (peer.connectionState === "connected") {
        setShareStatus(slot, slot.relayTimer ? "brewcamConnectedRelay" : "brewcamConnected");
        watchRelay(slot, peer);
      } else if (peer.connectionState === "failed") {
        closePeer(slot);
        setShareStatus(slot, "brewcamDirectFailed");
      }
    };
    await peer.setRemoteDescription(offer);
    await peer.setLocalDescription(await peer.createAnswer());
    await waitForIceGathering(peer, relay);
    if (slot.peer !== peer || slot.sessionId !== sessionId) return;
    await invoke("brewcam_answer", { sessionId, answer: peer.localDescription.toJSON() });
    if (slot.peer === peer && peer.connectionState !== "connected") setShareStatus(slot, "brewcamConnecting");
  }

  async function pollOffer(slot) {
    const sessionId = slot.sessionId;
    if (!sessionId || slot.polling) return;
    slot.polling = true;
    try {
      let result;
      try {
        result = await invoke("brewcam_offer", { sessionId });
      } catch (error) {
        if (slot.sessionId !== sessionId) return;
        if (shareEnded(error)) {
          console.error("BrewCam share is no longer available:", error);
          await stopShare(slot, "brewcamShareFailed");
        } else if (!slot.offerPollFailed) {
          console.warn("BrewCam offer polling interrupted; retrying:", error);
          slot.offerPollFailed = true;
        }
        return;
      }
      if (slot.sessionId !== sessionId) return;
      slot.offerPollFailed = false;
      if (slot.peer && result.viewerId === slot.viewerId) return;
      if (slot.peer) {
        // The viewer left or was replaced, for example by reloading the batch page.
        closePeer(slot);
        setShareStatus(slot, "brewcamWaitingViewer");
      }
      if (!result.offer || !result.viewerId) return;
      setShareStatus(slot, "brewcamConnecting");
      await connectViewer(slot, result.offer, sessionId, result.viewerId);
    } catch (error) {
      if (slot.sessionId !== sessionId) return;
      console.error("Could not negotiate BrewCam connection:", error);
      closePeer(slot);
      setShareStatus(slot, "brewcamDirectFailed");
    } finally {
      if (slot.sessionId === sessionId) slot.polling = false;
    }
  }

  function scheduleHeartbeat(slot, sessionId, delay = HEARTBEAT_MS) {
    slot.heartbeatTimer = setTimeout(async () => {
      if (slot.sessionId !== sessionId) return;
      try {
        await invoke("brewcam_heartbeat", { sessionId });
      } catch (error) {
        if (slot.sessionId !== sessionId) return;
        if (shareEnded(error)) {
          console.error("BrewCam share is no longer available:", error);
          await stopShare(slot, "brewcamShareFailed");
          return;
        }
        if (delay !== HEARTBEAT_RETRY_MS) console.warn("BrewCam heartbeat interrupted; retrying:", error);
        scheduleHeartbeat(slot, sessionId, HEARTBEAT_RETRY_MS);
        return;
      }
      if (slot.sessionId === sessionId) scheduleHeartbeat(slot, sessionId);
    }, delay);
  }

  async function startShare(slot) {
    if (slot.starting || slot.sessionId) return;
    if (!slot.stream) return setShareStatus(slot, "brewcamCameraRequired");
    if (!slot.batchId) return setShareStatus(slot, "brewcamBatchRequired");
    const generation = ++slot.generation;
    slot.starting = true;
    renderSlot(slot);
    try {
      const cameraName = (slot.refs.camera.selectedOptions[0]?.textContent || t("brewcamDefaultCamera"))
        .trim().replace(/\s+/g, " ").slice(0, 80);
      const sessionId = await invoke("brewcam_start", {
        batchId: slot.batchId,
        cameraName,
        cameraKey: slot.id,
      });
      if (generation !== slot.generation || !slots.includes(slot)) {
        await invoke("brewcam_stop", { sessionId }).catch((error) => {
          console.error("Could not stop an abandoned BrewCam session:", error);
        });
        return;
      }
      slot.sessionId = sessionId;
      slot.starting = false;
      slot.offerPollFailed = false;
      setShareStatus(slot, "brewcamWaitingViewer");
      slot.pollTimer = setInterval(() => pollOffer(slot), OFFER_POLL_MS);
      scheduleHeartbeat(slot, sessionId);
      void pollOffer(slot);
    } catch (error) {
      console.error("Could not start BrewCam sharing:", error);
      if (generation === slot.generation) setShareStatus(slot, "brewcamShareFailed");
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
      batchId: "",
      sessionId: null,
      starting: false,
      generation: 0,
      peer: null,
      polling: false,
      viewerId: null,
      pollTimer: null,
      heartbeatTimer: null,
      relayTimer: null,
      previewGeneration: 0,
      previewStarting: false,
      previewAbort: null,
      bridgeId: null,
      networkPeer: null,
      errorKey: "",
      errorDetail: "",
      shareKey: "brewcamNotSharing",
    };
    const item = element("li", "brewcam-slot");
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
    const networkFields = element("div");
    const networkNotice = element("p", "hint");
    const networkAddressLabel = element("label", "address-label");
    const networkAddress = element("input");
    networkAddress.id = `brewcam-network-address-${slot.id}`;
    networkAddress.type = "text";
    networkAddress.autocomplete = "off";
    networkAddress.placeholder = "rtsp://192.168.1.10:8554/live";
    networkAddressLabel.htmlFor = networkAddress.id;
    const networkUserLabel = element("label", "address-label");
    const networkUser = element("input");
    networkUser.id = `brewcam-network-user-${slot.id}`;
    networkUser.autocomplete = "off";
    networkUserLabel.htmlFor = networkUser.id;
    const networkPasswordLabel = element("label", "address-label");
    const networkPassword = element("input");
    networkPassword.id = `brewcam-network-password-${slot.id}`;
    networkPassword.type = "password";
    networkPassword.autocomplete = "new-password";
    networkPasswordLabel.htmlFor = networkPassword.id;
    networkFields.append(networkNotice, networkAddressLabel, networkAddress, networkUserLabel, networkUser, networkPasswordLabel, networkPassword);
    const batchLabel = element("label", "address-label");
    const batch = element("select");
    batch.id = `brewcam-batch-${slot.id}`;
    batchLabel.htmlFor = batch.id;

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

    const shareActions = element("div", "brewcam-actions");
    const share = element("button", "button-secondary");
    const stopShareButton = element("button", "button-secondary");
    share.type = stopShareButton.type = "button";
    shareActions.append(share, stopShareButton);
    const shareStatus = element("p", "hint");
    shareStatus.setAttribute("role", "status");
    shareStatus.setAttribute("aria-live", "polite");

    item.append(head, cameraLabel, camera, networkFields, batchLabel, batch, video, previewActions, message, shareActions, shareStatus);
    slot.refs = {
      item, title, status, remove, cameraLabel, camera, batchLabel, batch, video,
      start, stop, message, share, stopShare: stopShareButton, shareStatus,
      networkFields, networkNotice, networkAddressLabel, networkAddress,
      networkUserLabel, networkUser, networkPasswordLabel, networkPassword,
    };

    start.addEventListener("click", () => startPreview(slot));
    stop.addEventListener("click", () => {
      void stopShare(slot);
      stopStream(slot);
    });
    camera.addEventListener("change", () => {
      if (slot.stream && camera.value === NETWORK_CAMERA) {
        void stopShare(slot);
        stopStream(slot);
      } else if (slot.stream) startPreview(slot);
      else renderSlot(slot);
    });
    batch.addEventListener("change", () => {
      slot.batchId = batch.value;
      renderSlot(slot);
    });
    share.addEventListener("click", () => startShare(slot));
    stopShareButton.addEventListener("click", () => void stopShare(slot));
    remove.addEventListener("click", () => removeSlot(slot));

    slots.push(slot);
    list.append(item);
    render();
    return slot;
  }

  function removeSlot(slot) {
    if (slots.length < 2) return;
    void stopShare(slot);
    stopStream(slot);
    slots.splice(slots.indexOf(slot), 1);
    slot.refs.item.remove();
    render();
    addButton.focus();
  }

  async function stopAll() {
    await Promise.all(slots.map((slot) => stopShare(slot)));
    for (const slot of slots) stopStream(slot);
  }

  /** Preview-only cameras stop when the window is hidden; shared cameras keep streaming. */
  function stopPreviewsOnly() {
    for (const slot of slots) {
      if (slot.stream && !slot.sessionId && !slot.starting) stopStream(slot);
    }
  }

  function releaseAll() {
    for (const slot of slots) {
      stopStream(slot);
      closePeer(slot);
    }
  }

  addButton.addEventListener("click", () => {
    const slot = addSlot();
    slot?.refs.camera.focus();
  });
  addSlot();
  void refreshCameras();
  navigator.mediaDevices?.addEventListener?.("devicechange", () => void refreshCameras());

  return { render, renderBatches: render, stopAll, stopPreviewsOnly, releaseAll };
}
