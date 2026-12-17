export type BrewCamIceServer = {
  urls: string | string[];
  username?: string;
  credential?: string;
};

export const STUN_ONLY_ICE_SERVERS: BrewCamIceServer[] = [
  { urls: "stun:stun.l.google.com:19302" },
];

// Viewers fetch fresh credentials for every connection and relayed views end after 30 minutes,
// so an hour is enough while still limiting how long copied credentials stay usable.
export const TURN_CREDENTIAL_TTL_SECONDS = 3_600;

const ICE_URL_PATTERN = /^(stun|stuns|turn|turns):[^\s]+$/;
const MAX_ICE_SERVERS = 4;
const MAX_URLS_PER_SERVER = 8;

function isIceUrl(value: unknown): value is string {
  return typeof value === "string" && value.length <= 256 && ICE_URL_PATTERN.test(value);
}

function parseIceServer(value: unknown): BrewCamIceServer | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const server = value as Record<string, unknown>;
  const urls = Array.isArray(server.urls) ? server.urls : [server.urls];
  if (urls.length === 0 || urls.length > MAX_URLS_PER_SERVER || !urls.every(isIceUrl)) return null;
  const parsed: BrewCamIceServer = { urls: urls as string[] };
  const needsCredentials = (urls as string[]).some((url) => url.startsWith("turn"));
  if (needsCredentials) {
    if (typeof server.username !== "string" || typeof server.credential !== "string") return null;
    parsed.username = server.username;
    parsed.credential = server.credential;
  }
  return parsed;
}

/** Returns the iceServers list from Cloudflare, or null when it is missing or malformed. */
export function parseCloudflareIceServers(body: unknown): BrewCamIceServer[] | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const list = (body as Record<string, unknown>).iceServers;
  if (!Array.isArray(list) || list.length === 0 || list.length > MAX_ICE_SERVERS) return null;
  const servers = list.map(parseIceServer);
  if (servers.some((server) => server === null)) return null;
  const parsed = servers as BrewCamIceServer[];
  return parsed.some((server) => server.username) ? parsed : null;
}

/**
 * Issues short-lived Cloudflare TURN credentials so BrewCam can fall back to an encrypted relay
 * when a direct connection is blocked. Without configuration or on failure, BrewCam stays direct-only.
 */
export async function createBrewCamIceServers({
  keyId = process.env.CLOUDFLARE_TURN_KEY_ID,
  apiToken = process.env.CLOUDFLARE_TURN_KEY_API_TOKEN,
  fetchImpl = fetch,
}: {
  keyId?: string;
  apiToken?: string;
  fetchImpl?: typeof fetch;
} = {}): Promise<{ iceServers: BrewCamIceServer[]; relay: boolean }> {
  const trimmedKeyId = keyId?.trim();
  const trimmedToken = apiToken?.trim();
  if (!trimmedKeyId || !trimmedToken) return { iceServers: STUN_ONLY_ICE_SERVERS, relay: false };

  try {
    const response = await fetchImpl(
      `https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(trimmedKeyId)}/credentials/generate-ice-servers`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${trimmedToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ ttl: TURN_CREDENTIAL_TTL_SECONDS }),
        cache: "no-store",
        signal: AbortSignal.timeout(5_000),
      }
    );
    if (!response.ok) {
      console.error("Could not create BrewCam TURN credentials", response.status);
      return { iceServers: STUN_ONLY_ICE_SERVERS, relay: false };
    }
    const iceServers = parseCloudflareIceServers(await response.json().catch(() => null));
    if (!iceServers) {
      console.error("Cloudflare returned unexpected BrewCam TURN credentials");
      return { iceServers: STUN_ONLY_ICE_SERVERS, relay: false };
    }
    return { iceServers, relay: true };
  } catch (error) {
    console.error("Could not reach Cloudflare for BrewCam TURN credentials", error);
    return { iceServers: STUN_ONLY_ICE_SERVERS, relay: false };
  }
}
