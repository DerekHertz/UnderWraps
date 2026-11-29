import { createServer, type RequestListener, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { warmUpPaths } from "./warm-up";

// A unit test (vitest), not a Playwright spec: warm-up's request loop against a local fixture
// server. The token is synthetic, never a real session.
const TOKEN = "synthetic-log-canary";

let server: Server | undefined;
afterEach(async () => {
  await new Promise((resolve) => server?.close(resolve) ?? resolve(undefined));
  server = undefined;
});

async function serve(listener: RequestListener) {
  server = createServer(listener);
  await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(server!.address() as AddressInfo).port}`;
}

async function failure(promise: Promise<unknown>) {
  const error = await promise.then(
    () => expect.unreachable("warm-up should have failed"),
    (e: unknown) => e as Error,
  );
  return error;
}

describe("warmUpPaths", () => {
  it("names the route but never the session cookie when the connection drops", async () => {
    let cookie: string | undefined;
    const url = await serve((req) => {
      cookie = req.headers.cookie;
      req.socket.destroy();
    });
    const error = await failure(warmUpPaths(url, TOKEN, ["/my-list"]));
    // The request did carry the token: this is what Playwright's call log would echo.
    expect(cookie).toBe(`authjs.session-token=${TOKEN}`);
    expect(error.message).toMatch(/^warm-up \/my-list: /);
    for (const text of [error.message, String(error), error.stack ?? "", String(error.cause)]) {
      expect(text).not.toContain(TOKEN);
      expect(text).not.toContain("Call log");
    }
  });

  it("fails setup on a redirect to sign-in instead of passing it as a warm route", async () => {
    const url = await serve((req, res) => {
      if (req.url === "/") return res.writeHead(200).end("ok");
      res.writeHead(307, { location: "/sign-in?callbackUrl=%2Fshopping" }).end();
    });
    const error = await failure(warmUpPaths(url, TOKEN, ["/", "/shopping"]));
    expect(error.message).toContain("warm-up /shopping: expected 200, got 307 to /sign-in");
  });

  it("passes when every route answers 200", async () => {
    const url = await serve((_req, res) => res.writeHead(200).end("ok"));
    await expect(warmUpPaths(url, TOKEN, ["/", "/kids"])).resolves.toBeUndefined();
  });
});
