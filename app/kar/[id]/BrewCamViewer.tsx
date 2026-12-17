"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "@/lib/i18n/useTranslation";

type CameraSession = {
  id: string;
  cameraName: string;
  expiresAt: string;
};

const RTC_CONFIGURATION: RTCConfiguration = {
  iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
};

// Without trickle ICE the description is sent once, so send it as soon as a public (STUN) address
// is known rather than waiting for every network adapter to finish; slow adapters can take seconds.
function waitForIceGathering(peer: RTCPeerConnection, maxWaitMs = 2_000) {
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
      if (event.candidate?.type === "srflx" && !settleTimer) settleTimer = setTimeout(finish, 150);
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


type FeedMode = "idle" | "connecting" | "live";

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
  const translateRef = useRef(t);

  useEffect(() => {
    translateRef.current = t;
  }, [t]);

  const release = useCallback(
    (keepalive: boolean) => {
      attemptRef.current += 1;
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
    const directFailed = tr(
      "A direct video connection could not be made. This network may block peer-to-peer connections; no relay is used."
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
    const peer = new RTCPeerConnection(RTC_CONFIGURATION);
    peerRef.current = peer;
    peer.ontrack = (event) => {
      const video = videoRef.current;
      if (!video || !current()) return;
      video.srcObject = event.streams[0] ?? new MediaStream([event.track]);
      void video.play().catch(() => setError(translateRef.current("Tap play to view the camera.")));
    };
    peer.onconnectionstatechange = () => {
      if (!current()) return;
      if (peer.connectionState === "connected") setMode("live");
      else if (peer.connectionState === "failed") fail(directFailed);
    };

    try {
      peer.addTransceiver("video", { direction: "recvonly" });
      await peer.setLocalDescription(await peer.createOffer());
      await waitForIceGathering(peer);
      if (!current()) return;
      const offerResponse = await fetch(sessionUrl(session.id), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ viewerId, offer: peer.localDescription?.toJSON() }),
      });
      if (offerResponse.status === 409) {
        // This viewer never claimed the camera, so there is nothing to release on the server.
        if (viewerIdRef.current === viewerId) viewerIdRef.current = null;
        fail(tr("Someone else is viewing this camera right now."));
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
        await new Promise((resolve) => window.setTimeout(resolve, 400));
      }
      if (current()) throw new Error("Timed out waiting for camera");
    } catch (connectionError) {
      if (!current()) return;
      console.error("Could not connect to BrewCam:", connectionError);
      fail(directFailed);
    }
  }, [onSkip, release, session.id]);

  useEffect(() => {
    if (!isSkipped(session.id)) void start();
    return () => {
      void release(true);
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
      <div className="flex flex-wrap items-center justify-between gap-3">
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
            : t("Setting up a direct connection…")}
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

export default function BrewCamViewer({ batchId }: { batchId: string }) {
  const { t } = useTranslation();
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
    const interval = window.setInterval(refresh, 5_000);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [batchId]);

  return (
    <section className="mb-6 rounded-xl border border-white/10 bg-black/50 p-4" aria-labelledby="brewcam-title">
      <h2 id="brewcam-title" className="mb-3 text-lg font-semibold">{t("BrewCam")}</h2>
      <p className="mb-4 text-sm text-white/70">
        {t("Camera video connects directly to the Batchlogg Connect PC. Batchlogg does not relay or record the video.")}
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
    </section>
  );
}