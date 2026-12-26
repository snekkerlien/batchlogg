"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { BatchCameras } from "@/app/components/BrewingDevices";
import { useTranslation } from "@/lib/i18n/useTranslation";
import { refreshWhileVisible } from "@/lib/refreshWhileVisible";

type CameraSession = {
  id: string;
  cameraName: string;
  expiresAt: string;
};

const FALLBACK_RTC_CONFIGURATION: RTCConfiguration = {
  iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
};
// Relayed viewing is metered, so relayed views end after this long and the viewer can reconnect.
const RELAY_VIEW_LIMIT_MS = 30 * 60_000;

async function loadRtcConfiguration(): Promise<{ configuration: RTCConfiguration; relay: boolean }> {
  try {
    const response = await fetch("/api/brewcam/ice-servers", { cache: "no-store" });
    const body = await readJson(response);
    if (Array.isArray(body?.iceServers) && body.iceServers.length > 0) {
      return { configuration: { iceServers: body.iceServers as RTCIceServer[] }, relay: body.relay === true };
    }
  } catch (error) {
    console.warn("Could not load BrewCam relay servers; trying a direct connection only:", error);
  }
  return { configuration: FALLBACK_RTC_CONFIGURATION, relay: false };
}

async function usesRelay(peer: RTCPeerConnection) {
  const stats = await peer.getStats();
  let pair: RTCIceCandidatePairStats | undefined;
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
  return (
    stats.get(pair.localCandidateId)?.candidateType === "relay" ||
    stats.get(pair.remoteCandidateId)?.candidateType === "relay"
  );
}

// Without trickle ICE the description is sent once, so send it as soon as a public (STUN) address,
// or a relay address when a relay is available, is known rather than waiting for every network
// adapter to finish; slow adapters can take seconds.
function waitForIceGathering(peer: RTCPeerConnection, relay: boolean) {
  const maxWaitMs = relay ? 4_000 : 2_000;
  const readyType = relay ? "relay" : "srflx";
  if (peer.iceGatheringState === "complete") return Promise.resolve();
  return new Promise<void>((resolve) => {
    let settleTimer: ReturnType<typeof setTimeout> | undefined;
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
    function onCandidate(event: RTCPeerConnectionIceEvent) {
      // A short pause lets the IPv4 and IPv6 public addresses arrive together.
      if (event.candidate?.type === readyType && !settleTimer) settleTimer = setTimeout(finish, 150);
    }
    peer.addEventListener("icegatheringstatechange", onState);
    peer.addEventListener("icecandidate", onCandidate);
  });
}

async function readJson(response: Response) {
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) throw new Error("BrewCam request failed");
  return body as Record<string, unknown> | null;
}


type FeedMode = "idle" | "connecting" | "live" | "relayed";

function sessionUrl(sessionId: string, viewerId?: string) {
  const base = `/api/brewcam/sessions/${encodeURIComponent(sessionId)}`;
  return viewerId ? `${base}?viewerId=${encodeURIComponent(viewerId)}` : base;
}

/** One direct peer connection per shared camera, so several cameras can play at once. */
function BrewCamFeed({
  session,
  isSkipped,
  onSkip,
}: {
  session: CameraSession;
  isSkipped: (sessionId: string) => boolean;
  onSkip: (sessionId: string) => void;
}) {
  const { t } = useTranslation();
  const [mode, setMode] = useState<FeedMode>("idle");
  const [error, setError] = useState("");
  const videoRef = useRef<HTMLVideoElement>(null);
  const peerRef = useRef<RTCPeerConnection | null>(null);
  const viewerIdRef = useRef<string | null>(null);
  const attemptRef = useRef(0);
  const relayTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const translateRef = useRef(t);

  useEffect(() => {
    translateRef.current = t;
  }, [t]);

  const release = useCallback(
    (keepalive: boolean) => {
      attemptRef.current += 1;
      clearTimeout(relayTimerRef.current);
      relayTimerRef.current = undefined;
      const peer = peerRef.current;
      peerRef.current = null;
      peer?.close();
      if (videoRef.current) videoRef.current.srcObject = null;
      const viewerId = viewerIdRef.current;
      viewerIdRef.current = null;
      if (!viewerId) return Promise.resolve(true);
      return fetch(sessionUrl(session.id, viewerId), { method: "DELETE", keepalive })
        .then(readJson)
        .then(
          () => true,
          () => false
        );
    },
    [session.id]
  );

  const start = useCallback(async () => {
    const tr = translateRef.current;
    const connectionFailed = tr(
      "A video connection could not be made. This network may block camera video. Try again in a moment."
    );
    void release(false);
    const attempt = ++attemptRef.current;
    const current = () => attemptRef.current === attempt;
    const fail = (message: string) => {
      if (!current()) return;
      setError(message);
      setMode("idle");
      onSkip(session.id);
      void release(false);
    };

    setError("");
    setMode("connecting");
    const viewerId = crypto.randomUUID();
    viewerIdRef.current = viewerId;
    const { configuration, relay } = await loadRtcConfiguration();
    if (!current()) return;
    const peer = new RTCPeerConnection(configuration);
    peerRef.current = peer;
    peer.ontrack = (event) => {
      const video = videoRef.current;
      if (!video || !current()) return;
      video.srcObject = event.streams[0] ?? new MediaStream([event.track]);
      void video.play().catch(() => setError(translateRef.current("Tap play to view the camera.")));
    };
    peer.onconnectionstatechange = () => {
      if (!current()) return;
      if (peer.connectionState === "connected") {
        setMode(relayTimerRef.current ? "relayed" : "live");
        void usesRelay(peer)
          .then((relayed) => {
            if (!relayed || !current() || relayTimerRef.current) return;
            setMode("relayed");
            relayTimerRef.current = setTimeout(
              () =>
                fail(
                  translateRef.current(
                    "Viewing through the relay stops after 30 minutes. Select View live camera to keep watching."
                  )
                ),
              RELAY_VIEW_LIMIT_MS
            );
          })
          .catch((statsError) => console.warn("Could not check the BrewCam connection type:", statsError));
      } else if (peer.connectionState === "failed") fail(connectionFailed);
    };

    try {
      peer.addTransceiver("video", { direction: "recvonly" });
      await peer.setLocalDescription(await peer.createOffer());
      await waitForIceGathering(peer, relay);
      if (!current()) return;
      const offerResponse = await fetch(sessionUrl(session.id), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ viewerId, offer: peer.localDescription?.toJSON() }),
      });
      if (offerResponse.status === 409) {
        // This viewer never claimed the camera, so there is nothing to release on the server.
        if (viewerIdRef.current === viewerId) viewerIdRef.current = null;
        const { limit } = await offerResponse.json().catch(() => ({ limit: 1 }));
        fail(
          limit === 2
            ? tr("Two viewers are already watching this camera. One of them may be another tab or browser of yours.")
            : tr("This camera is already being watched. It may be open in another tab or browser of yours.")
        );
        return;
      }
      await readJson(offerResponse);

      const answerDeadline = Date.now() + 45_000;
      while (Date.now() < answerDeadline && current()) {
        const answerResponse = await fetch(sessionUrl(session.id, viewerId), { cache: "no-store" });
        const answer = (await readJson(answerResponse))?.answer;
        if (!current()) return;
        if (answer && typeof answer === "object") {
          await peer.setRemoteDescription(answer as RTCSessionDescriptionInit);
          return;
        }
        await new Promise((resolve) => window.setTimeout(resolve, 1_000));
      }
      if (current()) throw new Error("Timed out waiting for camera");
    } catch (connectionError) {
      if (!current()) return;
      console.error("Could not connect to BrewCam:", connectionError);
      fail(connectionFailed);
    }
  }, [onSkip, release, session.id]);

  useEffect(() => {
    const resume = () => {
      if (!isSkipped(session.id)) void start();
    };
    // Closing or reloading the page does not unmount this, so the place is given back here.
    const leave = () => void release(true);
    const comeBack = (event: PageTransitionEvent) => {
      if (event.persisted) resume();
    };
    resume();
    window.addEventListener("pagehide", leave);
    window.addEventListener("pageshow", comeBack);
    return () => {
      window.removeEventListener("pagehide", leave);
      window.removeEventListener("pageshow", comeBack);
      leave();
    };
  }, [isSkipped, release, session.id, start]);

  function stop() {
    onSkip(session.id);
    setMode("idle");
    setError("");
    void release(false).then((released) => {
      if (!released) setError(translateRef.current("Could not stop camera view. Close the page to release it."));
    });
  }

  return (
    <li className="grid content-start gap-3 rounded-lg border border-white/10 p-3">
      <div className="flex flex-wrap items-center justify-center gap-3">
        <h3 className="font-semibold">{session.cameraName}</h3>
        {mode === "idle" ? (
          <button
            type="button"
            className="rounded-lg bg-green-700 px-4 py-2 font-semibold hover:bg-green-600"
            onClick={() => void start()}
          >
            {t("View live camera")}
          </button>
        ) : (
          <button type="button" className="rounded-lg border border-white/20 px-3 py-2" onClick={stop}>
            {t("Stop viewing")}
          </button>
        )}
      </div>
      {error && <p role="alert" className="text-sm text-amber-200">{error}</p>}
      {mode !== "idle" && (
        <p role="status" aria-live="polite" className="text-sm text-white/70">
          {mode === "live"
            ? t("Live video from {cameraName}").replace("{cameraName}", session.cameraName)
            : mode === "relayed"
              ? t("Live video from {cameraName} through an encrypted relay").replace("{cameraName}", session.cameraName)
              : t("Connecting to the camera… This can take up to 20 seconds.")}
        </p>
      )}
      <video
        ref={videoRef}
        autoPlay
        muted
        playsInline
        controls
        className="w-full rounded-lg bg-black"
        aria-label={t("Live video from {cameraName}").replace("{cameraName}", session.cameraName)}
        hidden={mode === "idle"}
      />
    </li>
  );
}

export default function BrewCamViewer({ batchId, canChoose }: { batchId: string; canChoose: boolean }) {
  const { t } = useTranslation();
  const [choosing, setChoosing] = useState(false);
  const [sessions, setSessions] = useState<CameraSession[]>([]);
  const [error, setError] = useState("");
  const translateRef = useRef(t);
  // Feeds the viewer stopped or could not reach are not reopened automatically.
  const skippedSessionsRef = useRef(new Set<string>());
  const isSkipped = useCallback((sessionId: string) => skippedSessionsRef.current.has(sessionId), []);
  const skip = useCallback((sessionId: string) => {
    skippedSessionsRef.current.add(sessionId);
  }, []);

  useEffect(() => {
    translateRef.current = t;
  }, [t]);

  useEffect(() => {
    let active = true;
    const refresh = async () => {
      try {
        const response = await fetch(`/api/brewcam/sessions?batchId=${encodeURIComponent(batchId)}`, {
          cache: "no-store",
        });
        const body = await readJson(response);
        if (active && Array.isArray(body?.sessions)) {
          setSessions(body.sessions as CameraSession[]);
          setError("");
        }
      } catch {
        if (active) setError(translateRef.current("Could not load camera feeds. Refresh the page to try again."));
      }
    };
    void refresh();
    const stopRefreshing = refreshWhileVisible(refresh, 30_000);
    return () => {
      active = false;
      stopRefreshing();
    };
  }, [batchId]);

  return (
    <section className="mb-6 rounded-xl border border-white/10 bg-black/50 p-4 text-center" aria-labelledby="brewcam-title">
      <h2 id="brewcam-title" className="mb-3 text-lg font-semibold text-green-300">{t("BrewCam")}</h2>
      <p className="mb-4 text-sm text-white/70">
        {t("Camera video connects directly to the Batchlogg Connect PC when possible. If a network blocks that, it passes through an encrypted relay that cannot see the video. Batchlogg never records the video. Pictures for a timelapse are only saved if that is switched on in Connect.")}
      </p>
      {error && <p role="alert" className="mb-3 text-sm text-amber-200">{error}</p>}
      {sessions.length === 0 ? (
        <p className="text-sm text-white/60">{t("No camera is being shared with this batch from Batchlogg Connect.")}</p>
      ) : (
        <ul className={`grid gap-4 ${sessions.length > 1 ? "md:grid-cols-2" : ""}`}>
          {sessions.map((session) => (
            <BrewCamFeed key={session.id} session={session} isSkipped={isSkipped} onSkip={skip} />
          ))}
        </ul>
      )}
      {canChoose && (
        <div className="mt-4">
          <button
            type="button"
            aria-expanded={choosing}
            aria-controls="batch-cameras"
            onClick={() => setChoosing((open) => !open)}
            className="min-h-11 rounded-lg border border-white/20 px-4 py-2 text-sm hover:bg-white/10"
          >
            {choosing ? t("Close") : t("Choose a camera")}
          </button>
          {choosing && (
            <div id="batch-cameras" className="mt-3">
              <BatchCameras batchId={batchId} />
            </div>
          )}
        </div>
      )}
    </section>
  );
}