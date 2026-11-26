import http from "node:http";
import type { AddressInfo } from "node:net";
import { gzipSync } from "node:zlib";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { isPublicAddress } from "./address";
import {
  connectTo,
  fetchPage,
  MAX_BYTES,
  MAX_REDIRECTS,
  TIMEOUT_MS,
  type ConnectTarget,
  type FetchPageOptions,
} from "./fetch-page";
import { previewUrl } from "./preview";

// The SSRF guards, against a fixture server on 127.0.0.1. Nothing here touches the internet: every
// connection goes through `connect` below, which records it and only ever opens one to 127.0.0.1.
// A name like "shop.test" reaches the fixture only through the fake resolver.

const PRODUCT_HTML = `<html><head><title>Trail mug</title>
<meta property="og:image" content="https://cdn.example.test/mug.jpg">
<meta property="product:price:amount" content="24.99"></head></html>`;

let server: http.Server;
let port: number;
/** Requests the fixture server received, by path, with their headers. */
let received: { path: string; headers: http.IncomingHttpHeaders }[];
/** TCP connections the fixture server accepted. */
let accepted: number;
/** Every connection the fetcher asked for. */
let connects: ConnectTarget[];

beforeAll(async () => {
  server = http.createServer((req, res) => {
    received.push({ path: req.url ?? "", headers: req.headers });
    const html = { "content-type": "text/html; charset=utf-8" };
    const at = (host: string, path: string) => `http://${host}:${port}${path}`;
    switch (req.url) {
      case "/product":
        return res.writeHead(200, html).end(PRODUCT_HTML);
      case "/secret":
        return res.writeHead(200, html).end("<title>internal admin</title>");
      case "/to-loopback":
        return res.writeHead(302, { location: at("127.0.0.1", "/secret") }).end();
      case "/to-private-name":
        return res.writeHead(301, { location: at("internal.test", "/secret") }).end();
      case "/to-metadata":
        return res.writeHead(307, { location: "http://169.254.169.254/latest/meta-data/" }).end();
      case "/to-file":
        return res.writeHead(302, { location: "file:///etc/passwd" }).end();
      case "/relative":
        return res.writeHead(303, { location: "/product" }).end();
      case "/cookie":
        return res
          .writeHead(302, { "set-cookie": "session=abc; Path=/", location: "/product" })
          .end();
      case "/big":
        return res.writeHead(200, html).end(`<title>big</title>${"x".repeat(MAX_BYTES + 1)}`);
      case "/big-declared":
        res.writeHead(200, { ...html, "content-length": String(MAX_BYTES + 1) });
        return res.write("<title>declared big</title>");
      case "/gzip":
        return res
          .writeHead(200, { ...html, "content-encoding": "gzip" })
          .end(gzipSync(PRODUCT_HTML));
      case "/gzip-bomb":
        return res
          .writeHead(200, { ...html, "content-encoding": "gzip" })
          .end(gzipSync(Buffer.alloc(20 * MAX_BYTES, " ")));
      case "/slow-body":
        res.writeHead(200, html);
        res.write("<title>slow</title>");
        return; // Never ends.
      case "/slow-headers":
        return; // Never answers.
      case "/json":
        return res.writeHead(200, { "content-type": "application/json" }).end('{"title":"x"}');
      case "/not-found":
        return res.writeHead(404, html).end("<title>Not found</title>");
      default: {
        const hop = /^\/hop\/(\d+)$/.exec(req.url ?? "");
        if (hop) {
          const n = Number(hop[1]);
          const next = n === 0 ? "/product" : `/hop/${n - 1}`;
          return res.writeHead(302, { location: next }).end();
        }
        return res.writeHead(404).end();
      }
    }
  });
  server.on("connection", () => accepted++);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  port = (server.address() as AddressInfo).port;
});

afterAll(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
});

beforeEach(() => {
  received = [];
  accepted = 0;
  connects = [];
});

/** Records every connection; opens real ones to the fixture only, never anywhere else. */
function connect(target: ConnectTarget) {
  connects.push(target);
  if (target.address !== "127.0.0.1" || target.port !== port) {
    throw new Error(`test refused a connection to ${target.address}:${target.port}`);
  }
  return connectTo(target);
}

const NAMES: Record<string, string[]> = {
  "shop.test": ["127.0.0.1"],
  "internal.test": ["10.0.0.5"],
  "metadata.test": ["169.254.169.254"],
  "mixed.test": ["93.184.215.14", "10.0.0.5"],
  "mapped.test": ["::ffff:127.0.0.1"],
};
const resolved: string[] = [];
async function resolve(host: string) {
  resolved.push(host);
  return NAMES[host] ?? [];
}

/** The production guard, with fake DNS and the connection recorder. */
const guarded: FetchPageOptions = { resolve, connect };
/** Also lets the fixture's own name through, to test what happens after a first hop. */
const viaShop: FetchPageOptions = {
  resolve,
  connect,
  allowAddress: (address, host) =>
    (host === "shop.test" && address === "127.0.0.1") || isPublicAddress(address),
};

const url = (host: string, path: string) => `http://${host}:${port}${path}`;

describe("fetchPage reaches an allowed page", () => {
  it("connects to the vetted address and reads the page", async () => {
    resolved.length = 0;
    const page = await fetchPage(url("shop.test", "/product"), viaShop);
    expect(page).toEqual({ url: url("shop.test", "/product"), html: PRODUCT_HTML });
    // Resolved once, and the socket went to that IP: nothing re-resolves the name later.
    expect(resolved).toEqual(["shop.test"]);
    expect(connects).toEqual([{ address: "127.0.0.1", port, tls: false, servername: "shop.test" }]);
    expect(received[0].headers.host).toBe(`shop.test:${port}`);
  });

  it("follows a relative redirect and decompresses gzip", async () => {
    expect((await fetchPage(url("shop.test", "/relative"), viaShop))?.html).toBe(PRODUCT_HTML);
    expect((await fetchPage(url("shop.test", "/gzip"), viaShop))?.html).toBe(PRODUCT_HTML);
  });

  it("sends no cookies or auth headers, even after a Set-Cookie", async () => {
    expect(await fetchPage(url("shop.test", "/cookie"), viaShop)).not.toBeNull();
    expect(received.map((r) => r.path)).toEqual(["/cookie", "/product"]);
    for (const { headers } of received) {
      expect(Object.keys(headers).sort()).toEqual([
        "accept",
        "accept-encoding",
        "accept-language",
        "connection",
        "host",
        "user-agent",
      ]);
    }
  });

  it("previewUrl turns the page into a preview", async () => {
    expect(await previewUrl(url("shop.test", "/product"), viaShop)).toEqual({
      title: "Trail mug",
      priceCents: 2499,
      imageUrl: "https://cdn.example.test/mug.jpg",
    });
  });
});

describe("fetchPage refuses, without connecting", () => {
  it.each([
    ["loopback IPv4", "http://127.0.0.1:PORT/product"],
    ["loopback IPv6", "http://[::1]:PORT/product"],
    ["IPv4-mapped loopback", "http://[::ffff:127.0.0.1]:PORT/product"],
    ["private 10/8", "http://10.0.0.1:PORT/product"],
    ["private 192.168/16", "http://192.168.0.10/"],
    ["cloud metadata", "http://169.254.169.254/latest/meta-data/"],
    ["decimal loopback", "http://2130706433:PORT/product"],
    ["a name resolving to a private IP", "http://internal.test:PORT/product"],
    ["a name resolving to cloud metadata", "http://metadata.test/latest/meta-data/"],
    ["a name with one private address among public ones", "http://mixed.test:PORT/product"],
    ["a name resolving to mapped loopback", "http://mapped.test:PORT/product"],
    ["a name that doesn't resolve", "http://nowhere.test/"],
    ["a non-http scheme", "file:///etc/passwd"],
  ])("%s", async (_, raw) => {
    expect(await fetchPage(raw.replace("PORT", String(port)), guarded)).toBeNull();
    expect(await previewUrl(raw.replace("PORT", String(port)), guarded)).toEqual({});
    expect(connects).toEqual([]);
    expect(accepted).toBe(0);
  });

  it("credentials in the URL, even to an allowed host", async () => {
    expect(await fetchPage(url("user:pw@shop.test", "/product"), viaShop)).toBeNull();
    expect(connects).toEqual([]);
  });

  it.each([
    ["to a loopback IP", "/to-loopback"],
    ["to a name resolving to a private IP", "/to-private-name"],
    ["to cloud metadata", "/to-metadata"],
    ["to a file: URL", "/to-file"],
  ])("a redirect %s, after the allowed first hop", async (_, path) => {
    expect(await fetchPage(url("shop.test", path), viaShop)).toBeNull();
    // Only the first hop connected; the redirect target never did.
    expect(connects).toHaveLength(1);
    expect(received.map((r) => r.path)).toEqual([path]);
  });
});

describe("fetchPage gives up", () => {
  it(`after ${MAX_REDIRECTS} redirects`, async () => {
    expect(await fetchPage(url("shop.test", `/hop/${MAX_REDIRECTS - 1}`), viaShop)).not.toBeNull();
    received = [];
    expect(await fetchPage(url("shop.test", `/hop/${MAX_REDIRECTS}`), viaShop)).toBeNull();
    expect(received).toHaveLength(MAX_REDIRECTS + 1);
  });

  it("on a body over 1 MB, sent or declared, or decompressed", async () => {
    expect(MAX_BYTES).toBe(1024 * 1024);
    expect(await fetchPage(url("shop.test", "/big"), viaShop)).toBeNull();
    expect(await fetchPage(url("shop.test", "/big-declared"), viaShop)).toBeNull();
    expect(await fetchPage(url("shop.test", "/gzip-bomb"), viaShop)).toBeNull();
  });

  it("on a slow body or slow headers, at the deadline", async () => {
    expect(TIMEOUT_MS).toBe(5_000);
    for (const path of ["/slow-body", "/slow-headers"]) {
      const started = Date.now();
      expect(await fetchPage(url("shop.test", path), { ...viaShop, timeoutMs: 300 })).toBeNull();
      expect(Date.now() - started).toBeLessThan(2_000);
    }
  });

  it("on anything but a 2xx text/html page", async () => {
    expect(await fetchPage(url("shop.test", "/json"), viaShop)).toBeNull();
    expect(await fetchPage(url("shop.test", "/not-found"), viaShop)).toBeNull();
  });
});

describe("connectTo", () => {
  it("only takes an IP address, so it can never resolve a name itself", () => {
    expect(() =>
      connectTo({ address: "shop.test", port, tls: false, servername: "shop.test" }),
    ).toThrow("vetted IP address");
  });
});
