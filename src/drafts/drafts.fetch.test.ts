import { randomUUID } from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db";
import type { PgliteDb } from "@/db/pglite";
import { sessions, users } from "@/db/schema";
import { createFamily } from "@/family/actions";
import { FIXTURE_HOST } from "@/links/fixture-host";
import { importLinks, lookUpDrafts } from "./actions";
import { getImportScreen } from "./queries";

// Bulk import's lookups go through the same guarded fetcher as single-link autofill: nothing here
// is mocked below the session. Test mode is on, which (as in e2e) lets FIXTURE_HOST, and only that
// name, reach a local server on 127.0.0.1; every private address stays refused, so a batch that
// mixes the fixture shop with private-address links fills only the shop's draft, and the private
// ones stay link-only drafts that were never fetched.
vi.mock("@/db", async (importOriginal) => {
  const { createTestDb } = await import("@/db/pglite");
  const testDb = createTestDb();
  return { ...(await importOriginal<typeof import("@/db")>()), getDb: () => testDb };
});

let requestCookie = "";
vi.mock("next/headers", () => ({
  headers: async () =>
    new Headers({ host: "localhost:3000", "x-forwarded-proto": "http", cookie: requestCookie }),
  cookies: async () => ({ set: () => {} }),
}));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: async () => {},
}));
vi.mock("next/cache", () => ({ updateTag: () => {} }));

vi.stubEnv("AUTH_SECRET", "unit-test-only-not-a-secret");
vi.stubEnv("AUTH_TEST_MODE", "1");

const PAGE = `<!doctype html><html><head><title>Trail mug | Shop</title>
<script type="application/ld+json">{"@type":"Product","name":"Trail mug","offers":{"price":"24.99","priceCurrency":"USD"}}</script>
</head><body></body></html>`;

let db: PgliteDb;
let server: http.Server;
let port = 0;
const requests: string[] = [];

beforeAll(async () => {
  db = (await getDb()) as PgliteDb;
  server = http.createServer((req, res) => {
    requests.push(req.url ?? "");
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(PAGE);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  port = (server.address() as AddressInfo).port;
});
afterAll(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  await db.$client.close();
});

async function member(name: string) {
  const [user] = await db
    .insert(users)
    .values({ name, email: `${randomUUID()}@example.test` })
    .returning();
  const sessionToken = randomUUID();
  await db
    .insert(sessions)
    .values({ sessionToken, userId: user.id, expires: new Date(Date.now() + 60_000) });
  requestCookie = `authjs.session-token=${sessionToken}`;
  const data = new FormData();
  data.set("name", `${name}'s family`);
  await createFamily({}, data).catch(() => {});
}

describe("bulk import lookups", () => {
  it("use the guarded fetcher: a private-address link stays a link-only draft, never fetched", async () => {
    await member("Ann");
    const shop = `http://${FIXTURE_HOST}:${port}/shop-mug`;
    const privateLinks = [
      `http://127.0.0.1:${port}/loopback`,
      `http://192.168.1.1/router`,
      `http://169.254.169.254/latest/meta-data/`,
      `http://10.0.0.1/admin`,
    ];
    expect(await importLinks({ text: [shop, ...privateLinks].join("\n") })).toMatchObject({
      status: "imported",
      added: 5,
    });
    const { drafts } = await getImportScreen(null);
    for (let i = 0; i < drafts.length; i += 3) {
      await lookUpDrafts({ ids: drafts.slice(i, i + 3).map((d) => d.id) });
    }

    const after = (await getImportScreen(null)).drafts;
    expect(after.map((d) => [d.url, d.lookup, d.title, d.priceCents])).toEqual([
      [shop, "filled", "Trail mug", 2499],
      ...privateLinks.map((url) => [url, "nothing", null, null]),
    ]);
    // The local server saw the fixture shop's request and nothing else, though the loopback links
    // point straight at it.
    expect(requests).toEqual(["/shop-mug"]);
  });
});
