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

// Shaped like the page in issue #92: about 1.6 MB, its meta tags in the first 25 KB and the rest
// inline JSON in the body.
const LARGE_PRODUCT_HTML = `<!doctype html><html><head><title>W Black Pearl 90 | Shop</title>
${'<link rel="preload" href="/assets/app.js" as="script">\n'.repeat(400)}
<meta property="og:title" content="W Black Pearl 90">
<meta property="og:price:amount" content="749.99">
<meta property="og:price:currency" content="USD">
<meta property="og:image" content="https://cdn.example.test/black-pearl.jpg">
</head><body><script type="application/json">${'{"variant":1},'.repeat(115_000)}{}</script>
</body></html>`;

// Cut off at CUT_AT bytes: inside an attribute's quotes, between the two bytes of "é". The JSON-LD
// before it is whole.
const CUT_HTML = `<html><head><title>Trail mug | Shop</title>
<script type="application/ld+json">{"@type":"Product","name":"Trail mug","offers":{"price":"24.99"}}</script>
<meta property="og:image" content="https://cdn.example.test/café.jpg"></head></html>`;
const CUT_AT = Buffer.from(CUT_HTML).indexOf("é") + 1;

let server: http.Server;
let port: number;
/** Requests the fixture server received, by path, with their headers. */
let received: { path: string; headers: http.IncomingHttpHeaders }[];
/** TCP connections the fixture server accepted. */
let accepted: number;
/** Responses the fixture server saw closed before it finished them. */
let cutOff: string[];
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
      case "/big-declared": {
        const body = `<title>declared big</title>${"x".repeat(MAX_BYTES)}`;
        res.writeHead(200, { ...html, "content-length": String(body.length) });
        return res.end(body);
      }
      case "/large-product":
        return res.writeHead(200, html).end(LARGE_PRODUCT_HTML);
      case "/cut":
        return res.writeHead(200, html).end(CUT_HTML);
      case "/endless":
      case "/gzip-endless": {
        // Over the cap, then never ends: only stopping at the cap returns before the deadline.
        res.on("close", () => {
          if (!res.writableFinished) cutOff.push(req.url ?? "");
        });
        const page = `<title>endless</title>${" ".repeat(2 * MAX_BYTES)}`;
        if (req.url === "/endless") return res.writeHead(200, html).write(page);
        return res.writeHead(200, { ...html, "content-encoding": "gzip" }).write(gzipSync(page));
      }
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
  cutOff = [];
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

describe("fetchPage reads a page over 1 MB up to the cap", () => {
  const bytes = (page: { html: string } | null) => Buffer.byteLength(page?.html ?? "");

  it("previews a 1.6 MB product page from the tags in its head", async () => {
    expect(Buffer.byteLength(LARGE_PRODUCT_HTML)).toBeGreaterThan(1_600_000);
    expect(await previewUrl(url("shop.test", "/large-product"), viaShop)).toEqual({
      title: "W Black Pearl 90",
      priceCents: 74999,
      imageUrl: "https://cdn.example.test/black-pearl.jpg",
    });
  });

  it("keeps the first MAX_BYTES, sent or declared", async () => {
    expect(MAX_BYTES).toBe(1024 * 1024);
    for (const [path, title] of [
      ["/big", "<title>big</title>"],
      ["/big-declared", "<title>declared big</title>"],
    ]) {
      const page = await fetchPage(url("shop.test", path), viaShop);
      expect(page?.html.startsWith(title)).toBe(true);
      expect(bytes(page)).toBe(MAX_BYTES);
    }
  });

  it("counts the cap after decompression, so a gzip bomb stops at MAX_BYTES", async () => {
    const page = await fetchPage(url("shop.test", "/gzip-bomb"), viaShop);
    expect(page?.html).toBe(" ".repeat(MAX_BYTES));
  });

  it.each(["/endless", "/gzip-endless"])(
    "stops reading at the cap and closes the socket: %s",
    async (path) => {
      const started = Date.now();
      const page = await fetchPage(url("shop.test", path), { ...viaShop, timeoutMs: 3_000 });
      expect(Date.now() - started).toBeLessThan(2_000);
      expect(page?.html.startsWith("<title>endless</title>")).toBe(true);
      expect(bytes(page)).toBe(MAX_BYTES);
      await expect.poll(() => cutOff).toEqual([path]);
    },
  );

  it("decodes and previews a page cut off mid-tag and mid-character", async () => {
    const options = { ...viaShop, maxBytes: CUT_AT };
    const page = await fetchPage(url("shop.test", "/cut"), options);
    expect(page?.html.endsWith('content="https://cdn.example.test/caf�')).toBe(true);
    // The image's tag never closed, so only the JSON-LD before it counts.
    expect(await previewUrl(url("shop.test", "/cut"), options)).toEqual({
      title: "Trail mug",
      priceCents: 2499,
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
