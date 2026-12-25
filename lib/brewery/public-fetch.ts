import { lookup as dnsLookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";
import https from "node:https";
import type { LookupAddress, LookupOptions } from "node:dns";

const MAX_REDIRECTS = 3;
const REQUEST_TIMEOUT_MS = 5_000;

type FetchOptions = { accept: string; contentTypes: string[]; maxBytes: number; timeoutMs?: number; json?: unknown };
type PublicFile = { url: string; contentType: string; body: Buffer };

const blockedIpv4 = new BlockList();
// A list of its own, since "::ffff:0:0/96" would also match every IPv4 address.
const blockedIpv6 = new BlockList();
for (const subnet of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const) {
  blockedIpv4.addSubnet(subnet[0], subnet[1], "ipv4");
}
for (const subnet of [
  ["::", 128],
  ["::1", 128],
  ["::ffff:0:0", 96],
  ["64:ff9b::", 96],
  ["64:ff9b:1::", 48],
  ["100::", 64],
  ["2001::", 23],
  ["2001:db8::", 32],
  ["2002::", 16],
  ["fc00::", 7],
  ["fe80::", 10],
  ["ff00::", 8],
] as const) {
  blockedIpv6.addSubnet(subnet[0], subnet[1], "ipv6");
}
const globalIpv6Addresses = new BlockList();
globalIpv6Addresses.addSubnet("2000::", 3, "ipv6");

type PinnedAddress = LookupAddress;

export function isPublicAddress(address: string, family: number) {
  if (isIP(address) !== family) return false;
  return family === 4
    ? !blockedIpv4.check(address, "ipv4")
    : !blockedIpv6.check(address, "ipv6") && globalIpv6Addresses.check(address, "ipv6");
}

async function resolvePublicAddress(hostname: string): Promise<PinnedAddress> {
  const addresses = await dnsLookup(hostname, { all: true, verbatim: true });
  if (
    addresses.length === 0 ||
    addresses.some(({ address, family }) => !isPublicAddress(address, family))
  ) {
    throw new Error("Product page host is not publicly reachable.");
  }
  return addresses[0];
}

function getFile(url: URL, pinnedAddress: PinnedAddress, { accept, contentTypes, maxBytes, timeoutMs = REQUEST_TIMEOUT_MS, json }: FetchOptions): Promise<{
  status: number;
  location: string | null;
  contentType: string;
  body: Buffer;
}> {
  const requestBody = json === undefined ? null : JSON.stringify(json);
  return new Promise((resolve, reject) => {
    const agent = new https.Agent({
      lookup(
        hostname: string,
        options: LookupOptions,
        callback: (
          error: NodeJS.ErrnoException | null,
          address: string | LookupAddress[],
          family?: number
        ) => void
      ) {
        if (hostname !== url.hostname) {
          callback(Object.assign(new Error("Unexpected product page host."), { code: "EINVAL" }), "", 0);
          return;
        }
        // Newer versions of Node.js ask for a list.
        if (options.all) callback(null, [pinnedAddress]);
        else callback(null, pinnedAddress.address, pinnedAddress.family);
      },
    });
    const request = https.request(
      url,
      {
        agent,
        method: requestBody === null ? "GET" : "POST",
        headers: {
          Accept: accept,
          "User-Agent": "BatchloggCatalogue/1.0",
          ...(requestBody !== null && { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(requestBody) }),
        },
        timeout: timeoutMs,
      },
      (response) => {
        const status = response.statusCode ?? 0;
        const location = response.headers.location ?? null;
        const contentType = response.headers["content-type"] ?? "";
        if (status >= 300 && status < 400) {
          response.resume();
          response.once("end", () => {
            agent.destroy();
            resolve({ status, location, contentType, body: Buffer.alloc(0) });
          });
          return;
        }
        if (!contentTypes.some((type) => contentType.toLowerCase().includes(type))) {
          response.resume();
          response.once("end", () => {
            agent.destroy();
            resolve({ status, location, contentType, body: Buffer.alloc(0) });
          });
          return;
        }
        const declaredLength = Number(response.headers["content-length"] ?? 0);
        if (declaredLength > maxBytes) {
          request.destroy(new Error("Product page is too large to inspect."));
          return;
        }
        const chunks: Buffer[] = [];
        let totalBytes = 0;
        response.on("data", (chunk: Buffer | string) => {
          const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          totalBytes += buffer.length;
          if (totalBytes > maxBytes) {
            request.destroy(new Error("Product page is too large to inspect."));
            return;
          }
          chunks.push(buffer);
        });
        response.once("end", () => {
          agent.destroy();
          resolve({
            status,
            location,
            contentType,
            body: Buffer.concat(chunks),
          });
        });
      }
    );
    request.once("timeout", () => request.destroy(new Error("Product page request timed out.")));
    request.once("error", (error) => {
      agent.destroy();
      reject(error);
    });
    // The timeout above only counts silence, so a server that answers very slowly is stopped here.
    const deadline = setTimeout(() => request.destroy(new Error("Product page request timed out.")), timeoutMs * 3);
    request.once("close", () => clearTimeout(deadline));
    request.end(requestBody ?? undefined);
  });
}

/**
 * Downloads a file from an address that a user has written. Only public HTTPS addresses are
 * opened, and the address is checked again after every redirect.
 */
export async function fetchPublicFile(address: string, options: FetchOptions): Promise<PublicFile> {
  let url = new URL(address);
  for (let redirect = 0; redirect <= MAX_REDIRECTS; redirect += 1) {
    if (
      url.protocol !== "https:" ||
      !url.hostname ||
      url.username ||
      url.password ||
      (url.port && url.port !== "443") ||
      isIP(url.hostname.replace(/^\[|\]$/g, "")) ||
      /(?:^|\.)(?:localhost|local|internal)$/i.test(url.hostname)
    ) {
      throw new Error("Only public HTTPS product links can be checked.");
    }
    const file = await getFile(url, await resolvePublicAddress(url.hostname), options);
    if (file.status >= 300 && file.status < 400 && file.location) {
      if (redirect === MAX_REDIRECTS) {
        throw new Error("Product page redirected too many times.");
      }
      url = new URL(file.location, url);
      continue;
    }
    if (file.status < 200 || file.status >= 300) {
      throw new Error("The product page could not be read.");
    }
    return { url: url.toString(), contentType: file.contentType, body: file.body };
  }
  throw new Error("Product page redirected too many times.");
}
