import { createHash, randomBytes } from "node:crypto";

export const CONNECT_TOKEN_PREFIX = "bcn_";
export const CONNECT_SESSION_IDLE_DAYS = 90;
export const MAX_CONNECT_SESSIONS = 10;

const TOKEN_PATTERN = /^bcn_[A-Za-z0-9_-]{43}$/;

export function createConnectToken() {
  const token = `${CONNECT_TOKEN_PREFIX}${randomBytes(32).toString("base64url")}`;
  return { token, hash: hashConnectToken(token) };
}

export function hashConnectToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export function readBearerToken(request: Request) {
  const header = request.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(\S+)$/i.exec(header);
  return match ? match[1] : null;
}

export function isConnectToken(value: string | null): value is string {
  return typeof value === "string" && TOKEN_PATTERN.test(value);
}

export function isConnectSessionExpired(lastUsedAt: string, now = Date.now()) {
  const lastUsed = Date.parse(lastUsedAt);
  return !Number.isFinite(lastUsed) ||
    now - lastUsed > CONNECT_SESSION_IDLE_DAYS * 24 * 60 * 60 * 1000;
}
