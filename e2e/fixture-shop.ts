import http from "node:http";
import type { AddressInfo } from "node:net";
import { FIXTURE_HOST } from "../src/links/fixture-host";

// A pretend shop for link autofill (#51), served on 127.0.0.1. The app reaches it as FIXTURE_HOST
// only in test mode (src/links/test-fixture.ts); the browser reaches it through the
// HOST_RESOLVER_ARG launch flag the Playwright configs pass. Nothing here touches the internet.

export { FIXTURE_HOST };

/**
 * The fixture shop under the longest single name DNS allows: a 63-letter label with nowhere to
 * break, for layouts that print the shop's name. Test mode lets the app reach it like FIXTURE_HOST
 * (src/links/test-fixture.ts); its pages still point their pictures at FIXTURE_HOST.
 */
export const LONG_FIXTURE_HOST = `${"longshopname".repeat(6).slice(0, 63)}.${FIXTURE_HOST}`;

/** Chromium flag: load FIXTURE_HOST images from the local fixture server. */
export const HOST_RESOLVER_ARG = `--host-resolver-rules=MAP ${FIXTURE_HOST} 127.0.0.1`;

export type FixtureProduct = { path: string; title: string; price: string; shown: string };

export const MUG = {
  path: "/mug",
  title: "Speckled enamel camp mug",
  price: "18.50",
  shown: "$18.50",
} as const;
export const KITE = {
  path: "/kite",
  title: "Rainbow delta kite",
  price: "42",
  shown: "$42",
} as const;
export const LAMP = {
  path: "/lamp",
  title: "Brass reading lamp",
  price: "64.99",
  shown: "$64.99",
} as const;
/** Everything the shop sells, by path; each picture is at `${path}.svg`. */
export const PRODUCTS: readonly FixtureProduct[] = [MUG, KITE, LAMP];

// A simple drawing of the product, as a shop's product photo would be.
const MUG_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200">
<rect width="200" height="200" fill="#f4f1ec"/>
<path d="M140 80h12a22 22 0 0 1 0 44h-12" fill="none" stroke="#2a3b6b" stroke-width="10"/>
<rect x="46" y="62" width="100" height="96" rx="12" fill="#2a3b6b"/>
<g fill="#f4f1ec"><circle cx="70" cy="90" r="3"/><circle cx="96" cy="120" r="2.5"/><circle cx="122" cy="84" r="3"/>
<circle cx="80" cy="140" r="2.5"/><circle cx="118" cy="132" r="3"/><circle cx="104" cy="98" r="2"/></g>
<ellipse cx="96" cy="62" rx="50" ry="8" fill="#3c4f86"/></svg>`;

function productPage(origin: string, item: FixtureProduct) {
  const product = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: item.title,
    image: `${origin}${item.path}.svg`,
    offers: { "@type": "Offer", price: item.price, priceCurrency: "USD" },
  };
  return `<!doctype html><html><head><title>${item.title} | Fixture Shop</title>
<meta property="og:title" content="${item.title}">
<script type="application/ld+json">${JSON.stringify(product)}</script>
</head><body><h1>${item.title}</h1></body></html>`;
}

/** The mug drawing in another colour, so each product's picture is told apart in screenshots. */
const SVG_COLORS: Record<string, string> = {
  "/mug": "#2a3b6b",
  "/kite": "#b8432f",
  "/lamp": "#8a6d1f",
};

export type FixtureShop = {
  /** The shop as the app and browser reach it: http://shop.fixture.test:<port>. */
  origin: string;
  port: number;
  /** Paths requested so far, with whether a cookie came along. */
  requests: { path: string; cookie: boolean }[];
  close(): Promise<void>;
};

export async function startFixtureShop(): Promise<FixtureShop> {
  const requests: FixtureShop["requests"] = [];
  let origin = "";
  const server = http.createServer((req, res) => {
    requests.push({ path: req.url ?? "", cookie: req.headers.cookie !== undefined });
    const page = PRODUCTS.find((p) => p.path === req.url);
    const picture = PRODUCTS.find((p) => `${p.path}.svg` === req.url);
    if (page) {
      res
        .writeHead(200, { "content-type": "text/html; charset=utf-8" })
        .end(productPage(origin, page));
    } else if (picture) {
      res
        .writeHead(200, { "content-type": "image/svg+xml" })
        .end(MUG_SVG.replaceAll("#2a3b6b", SVG_COLORS[picture.path]));
    } else {
      res.writeHead(404, { "content-type": "text/plain" }).end("not found");
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  origin = `http://${FIXTURE_HOST}:${port}`;
  return {
    origin,
    port,
    requests,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}
