import { createHmac } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

// How long a camera stays shared after Connect was last heard from.
export const POLLED_TTL_MS = 60_000;
// Connect 0.1.9 and newer hold a connection to Supabase Realtime and are told when there is something to
// ask for, so they are silent while nobody is watching. They still report once a day.
export const SIGNALED_TTL_MS = 7 * 24 * 60 * 60_000;
// A camera that has been silent this long is asked whether it is still there when someone could watch it.
const CONFIRM_AFTER_MS = 5 * 60_000;
// Asked again when it has not answered after this long.
const ASK_AGAIN_MS = 20_000;
const SEND_TIMEOUT_MS = 2_000;

type SharedSession = { id: string; expires_at: string };

// Only the server and the Connect that shares the camera know the topic. Signals contain nothing but the
// request to ask Batchlogg, where access is checked.
export function signalTopic(sessionId: string) {
  return createHmac("sha256", process.env.SUPABASE_SERVICE_ROLE_KEY!)
    .update(`brewcam-signal:${sessionId}`)
    .digest("hex");
}

export function signalAccess(sessionId: string) {
  const url = new URL("/realtime/v1/websocket", process.env.NEXT_PUBLIC_SUPABASE_URL!);
  url.protocol = url.protocol === "http:" ? "ws:" : "wss:";
  url.searchParams.set("apikey", process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
  url.searchParams.set("vsn", "1.0.0");
  return { url: url.href, topic: signalTopic(sessionId) };
}

// Asks Connect to check these cameras now. Returns false when the signal could not be sent; Connect then
// finds out at its next check.
export async function signalConnect(sessionIds: string[], send: typeof fetch = fetch): Promise<boolean> {
  if (!sessionIds.length) return true;
  try {
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY!;
    const response = await send(
      new URL("/realtime/v1/api/broadcast", process.env.NEXT_PUBLIC_SUPABASE_URL!),
      {
        method: "POST",
        headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: sessionIds.map((id) => ({
            topic: signalTopic(id),
            event: "check",
            payload: {},
            private: false,
          })),
        }),
        cache: "no-store",
        signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
      }
    );
    if (!response.ok) throw new Error(`Supabase Realtime answered ${response.status}`);
    return true;
  } catch (error) {
    console.error("Could not signal Batchlogg Connect", error);
    return false;
  }
}

export function needsConfirming(expiresAt: string, now = Date.now()) {
  const left = new Date(expiresAt).getTime() - now;
  if (left > POLLED_TTL_MS) return left < SIGNALED_TTL_MS - CONFIRM_AFTER_MS;
  return left < POLLED_TTL_MS - ASK_AGAIN_MS;
}

// Asks Connect whether these cameras are still shared. One that does not answer disappears after a minute,
// like one that stops checking.
export async function confirmSharing(
  serviceRole: SupabaseClient,
  sessions: SharedSession[],
  send: typeof fetch = fetch
) {
  if (!(await signalConnect(sessions.map((session) => session.id), send))) return;
  const now = Date.now();
  await Promise.all(
    sessions
      .filter((session) => new Date(session.expires_at).getTime() > now + POLLED_TTL_MS)
      .map(async (session) => {
        const { error } = await serviceRole
          .from("brewcam_sessions")
          .update({ expires_at: new Date(now + POLLED_TTL_MS).toISOString() })
          .eq("id", session.id)
          // Connect may have answered already.
          .eq("expires_at", session.expires_at);
        if (error) console.error("Could not confirm a BrewCam camera", error);
      })
  );
}

// The same for the cameras the user shares.
export async function confirmUserCameras(serviceRole: SupabaseClient, userId: string) {
  const { data, error } = await serviceRole
    .from("brewcam_sessions")
    .select("id, expires_at")
    .eq("user_id", userId)
    .is("ended_at", null)
    .gt("expires_at", new Date(Date.now() + POLLED_TTL_MS).toISOString());
  if (error) return console.error("Could not load shared BrewCam cameras", error);
  await confirmSharing(serviceRole, (data ?? []).filter((session) => needsConfirming(session.expires_at)));
}
