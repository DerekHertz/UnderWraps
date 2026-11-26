import http from "node:http";
import type { AddressInfo } from "node:net";
import { FIXTURE_HOST } from "../src/links/fixture-host";

// A pretend shop for link autofill (#51), served on 127.0.0.1. The app reaches it as FIXTURE_HOST
// only in test mode (src/links/test-fixture.ts); the browser reaches it through the
// HOST_RESOLVER_ARG launch flag the Playwright configs pass. Nothing here touches the internet.

export { FIXTURE_HOST };

/** Chromium flag: load FIXTURE_HOST images from the local fixture server. */
export const HOST_RESOLVER_ARG = `--host-resolver-rules=MAP ${FIXTURE_HOST} 127.0.0.1`;

export const MUG = {
  title: "Speckled enamel camp mug",
  price: "18.50",
  shown: "$18.50",
} as const;

// A simple drawing of the product, as a shop's product photo would be.
const MUG_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200">
<rect width="200" height="200" fill="#f4f1ec"/>
<path d="M140 80h12a22 22 0 0 1 0 44h-12" fill="none" stroke="#2a3b6b" stroke-width="10"/>
<rect x="46" y="62" width="100" height="96" rx="12" fill="#2a3b6b"/>
<g fill="#f4f1ec"><circle cx="70" cy="90" r="3"/><circle cx="96" cy="120" r="2.5"/><circle cx="122" cy="84" r="3"/>
<circle cx="80" cy="140" r="2.5"/><circle cx="118" cy="132" r="3"/><circle cx="104" cy="98" r="2"/></g>
<ellipse cx="96" cy="62" rx="50" ry="8" fill="#3c4f86"/></svg>`;

function productPage(origin: string) {
  const product = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: MUG.title,
    image: `${origin}/mug.svg`,
    offers: { "@type": "Offer", price: MUG.price, priceCurrency: "USD" },
  };
  return `<!doctype html><html><head><title>${MUG.title} | Fixture Shop</title>
<meta property="og:title" content="${MUG.title}">
<script type="application/ld+json">${JSON.stringify(product)}</script>
</head><body><h1>${MUG.title}</h1></body></html>`;
}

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
    if (req.url === "/mug") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(productPage(origin));
    } else if (req.url === "/mug.svg") {
      res.writeHead(200, { "content-type": "image/svg+xml" }).end(MUG_SVG);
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
