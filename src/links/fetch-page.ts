import "server-only";
import { lookup } from "node:dns/promises";
import http from "node:http";
import net from "node:net";
import { pipeline, type Duplex, type Readable } from "node:stream";
import tls from "node:tls";
import zlib from "node:zlib";
import { isPublicAddress } from "./address";

// Fetches a product page for the link preview, with server-side request forgery (SSRF) guards:
// - http(s) only, no credentials in the URL, at most 2048 characters;
// - the host is resolved once per hop, every address must be public (./address.ts), and the
//   socket is opened to that vetted IP (`connect` never sees a hostname), so DNS rebinding between
//   the check and the connect can't redirect it;
// - redirects are followed by hand, at most MAX_REDIRECTS, each hop vetted the same way;
// - one deadline (TIMEOUT_MS) covers DNS, connect, headers and body; only text/html is read, and
//   only its first MAX_BYTES after decompression (the rest is never read);
// - the request carries no cookies or auth headers, only the fixed ones below.
// Any failure is null: the caller shows nothing rather than an error.

export const TIMEOUT_MS = 5_000;
export const MAX_BYTES = 1024 * 1024;
export const MAX_REDIRECTS = 3;
const URL_MAX = 2048;

/** The only headers ever sent. Never cookies, Authorization or anything from the user's request. */
const REQUEST_HEADERS = {
  "user-agent": "Mozilla/5.0 (compatible; under-wraps-link-preview/1.0)",
  accept: "text/html,application/xhtml+xml;q=0.9",
  "accept-encoding": "gzip, deflate, br",
  "accept-language": "en-US,en;q=0.8",
} as const;

/** Every address a hostname resolves to. */
export type Resolve = (hostname: string) => Promise<string[]>;
/** Whether the preview may connect to `address`, which `hostname` resolved to (or was). */
export type AllowAddress = (address: string, hostname: string) => boolean;
export type ConnectTarget = {
  /** A vetted IP address, never a hostname. */
  address: string;
  port: number;
  tls: boolean;
  /** The hostname for TLS SNI and certificate checks; undefined for an IP-literal URL. */
  servername: string | undefined;
};
export type Connect = (target: ConnectTarget) => Duplex;

/**
 * Seams for tests: a fake resolver and allowlist to reach a local fixture server, a spy on
 * connections, shorter limits. Production passes nothing, so every guard is on; no environment
 * variable reaches these.
 */
export type FetchPageOptions = {
  resolve?: Resolve;
  allowAddress?: AllowAddress;
  connect?: Connect;
  timeoutMs?: number;
  maxBytes?: number;
};

export type FetchedPage = { url: string; html: string };

export const resolveAll: Resolve = async (hostname) =>
  (await lookup(hostname, { all: true })).map((a) => a.address);

export const allowPublic: AllowAddress = (address) => isPublicAddress(address);

/** Opens a socket to an IP address. Refuses a hostname, so nothing here can resolve DNS again. */
export const connectTo: Connect = ({ address, port, tls: secure, servername }) => {
  if (!net.isIP(address)) throw new Error("connectTo takes a vetted IP address");
  return secure
    ? tls.connect({ host: address, port, servername, ALPNProtocols: ["http/1.1"] })
    : net.connect({ host: address, port });
};

/** The page at `rawUrl` as HTML text, after redirects; null on any failure or refusal. */
export async function fetchPage(
  rawUrl: string,
  options: FetchPageOptions = {},
): Promise<FetchedPage | null> {
  const resolve = options.resolve ?? resolveAll;
  const allowAddress = options.allowAddress ?? allowPublic;
  const connect = options.connect ?? connectTo;
  const maxBytes = options.maxBytes ?? MAX_BYTES;
  const deadline = new AbortController();
  const timer = setTimeout(() => deadline.abort(), options.timeoutMs ?? TIMEOUT_MS);
  try {
    let url = fetchableUrl(rawUrl);
    for (let hop = 0; url; hop++) {
      const host = bareHost(url.hostname);
      const address = await untilAborted(vet(host, resolve, allowAddress), deadline.signal);
      if (!address) return null;
      const response = await get(url, address, connect, deadline.signal);
      const status = response.statusCode ?? 0;
      if ([301, 302, 303, 307, 308].includes(status)) {
        response.destroy();
        const location = response.headers.location;
        if (hop >= MAX_REDIRECTS || !location) return null;
        url = fetchableUrl(location, url);
        continue;
      }
      const type = response.headers["content-type"] ?? "";
      if (status < 200 || status > 299 || !isHtml(type)) {
        response.destroy();
        return null;
      }
      const body = await readCapped(response, maxBytes);
      return body && { url: url.href, html: decode(body, type) };
    }
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    // Tears down whatever is still open: a socket mid-body, a pending connect.
    deadline.abort();
  }
}

/** `raw` (relative to `base`) as a URL the preview may request, or null. */
function fetchableUrl(raw: string, base?: URL): URL | null {
  let url: URL;
  try {
    url = new URL(raw, base);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (url.username || url.password || url.href.length > URL_MAX) return null;
  return url;
}

/** "[::1]" -> "::1": URL keeps IPv6 literals in brackets. */
function bareHost(hostname: string): string {
  return hostname.startsWith("[") ? hostname.slice(1, -1) : hostname;
}

/**
 * The one address to connect to: the literal itself, or the first address the name resolves to.
 * Null unless every address passes, so a name with one private record among public ones is refused.
 */
async function vet(
  host: string,
  resolve: Resolve,
  allowAddress: AllowAddress,
): Promise<string | null> {
  const addresses = net.isIP(host) ? [host] : await resolve(host);
  if (addresses.length === 0) return null;
  if (!addresses.every((a) => net.isIP(a) && allowAddress(a, host))) return null;
  return addresses[0];
}

function get(
  url: URL,
  address: string,
  connect: Connect,
  signal: AbortSignal,
): Promise<http.IncomingMessage> {
  const secure = url.protocol === "https:";
  const host = bareHost(url.hostname);
  return new Promise((resolve, reject) => {
    const request = http.request(
      {
        method: "GET",
        path: `${url.pathname}${url.search}`,
        setHost: false,
        headers: { host: url.host, ...REQUEST_HEADERS },
        // No agent: each request gets its own socket, opened to the vetted address.
        createConnection: () =>
          connect({
            address,
            port: Number(url.port) || (secure ? 443 : 80),
            tls: secure,
            servername: net.isIP(host) ? undefined : host,
          }),
        signal,
      },
      (response) => {
        response.on("error", () => {});
        resolve(response);
      },
    );
    request.on("error", reject);
    request.end();
  });
}

function isHtml(contentType: string): boolean {
  return contentType.split(";")[0].trim().toLowerCase() === "text/html";
}

/**
 * The body, decompressed and cut off at `maxBytes`: past that it stops reading and closes the
 * socket. A declared length over the cap is no reason to refuse, since product pages often run past
 * 1 MB of inline JSON with everything a preview needs near the top. Null on a bad stream.
 */
async function readCapped(response: http.IncomingMessage, maxBytes: number) {
  const body = decompressed(response);
  if (!body) {
    response.destroy();
    return null;
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of body as AsyncIterable<Buffer>) {
    const room = maxBytes - size;
    chunks.push(chunk.length > room ? chunk.subarray(0, room) : chunk);
    size += Math.min(chunk.length, room);
    // Leaving the loop destroys `body`; the response goes too, before any more is inflated.
    if (size >= maxBytes) break;
  }
  response.destroy();
  return Buffer.concat(chunks);
}

function decompressed(response: http.IncomingMessage): Readable | null {
  const encoding = (response.headers["content-encoding"] ?? "identity").trim().toLowerCase();
  const inflate =
    encoding === "gzip" || encoding === "x-gzip"
      ? zlib.createGunzip()
      : encoding === "deflate"
        ? zlib.createInflate()
        : encoding === "br"
          ? zlib.createBrotliDecompress()
          : null;
  if (encoding === "identity") return response;
  if (!inflate) return null;
  return pipeline(response, inflate, () => {});
}

function decode(body: Buffer, contentType: string): string {
  const charset = /charset\s*=\s*"?([\w.:-]+)/i.exec(contentType)?.[1] ?? "utf-8";
  try {
    return new TextDecoder(charset).decode(body);
  } catch {
    return new TextDecoder("utf-8").decode(body);
  }
}

/** `promise`, or a rejection once `signal` aborts, whichever comes first. */
function untilAborted<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(new Error("Link preview timed out"));
    if (signal.aborted) return onAbort();
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener("abort", onAbort));
  });
}
