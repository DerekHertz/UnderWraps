// Test-only: a local fixture shop for the backfill tests (./backfill.test.ts and
// ./backfill.postgres.test.ts), reached through previewUrl with the test-mode fetch options
// (./test-fixture.ts), and wishes seeded under the family lock the guard trigger requires.
import http from "node:http";
import type { AddressInfo } from "node:net";
import { eq } from "drizzle-orm";
import type { Db } from "@/db";
import type { ItemId } from "@/db/ids";
import { items } from "@/db/schema";
import { addAdult, addItem, createFamily, type TestMember } from "@/db/test-fixtures";
import { withFamilyWrite } from "@/family/lock";
import { FIXTURE_HOST } from "./fixture-host";
import { previewUrl } from "./preview";
import { previewOptions } from "./test-fixture";

/** A secret-looking query that must never reach the report. */
export const SECRET_QUERY = "token=sk_live_fixture_7f3a9c";

const PAGES: Record<string, string> = {
  // Everything: name, price and picture.
  "/full": `<html><head><title>Trail mug | Shop</title>
<script type="application/ld+json">{"@type":"Product","name":"Trail mug","image":"https://cdn.example.test/mug.jpg","offers":{"price":"24.99","priceCurrency":"USD"}}</script>
</head></html>`,
  // A name and a picture, no price.
  "/no-price": `<html><head><meta property="og:title" content="Wool socks">
<meta property="og:image" content="https://cdn.example.test/socks.jpg"></head></html>`,
  // Nothing a preview can use.
  "/empty": "<html><head></head><body>Hello</body></html>",
};

export type Shop = {
  /** A link on the fixture shop (or `sub`.FIXTURE_HOST) to `path`. */
  url(path: string, sub?: string): string;
  /** Paths requested, in order. */
  requests: string[];
  /** The most requests the shop ever had in flight at once. */
  maxInFlight: number;
  close(): Promise<void>;
};

/** Ports the task's other servers use: never listen on these. */
const RESERVED = new Set([55477]);

export async function openShop(): Promise<Shop> {
  let inFlight = 0;
  const shop = { requests: [] as string[], maxInFlight: 0 };
  const server = http.createServer((req, res) => {
    const path = (req.url ?? "").split("?")[0];
    shop.requests.push(path);
    inFlight++;
    shop.maxInFlight = Math.max(shop.maxInFlight, inFlight);
    res.on("close", () => inFlight--);
    const page = PAGES[path];
    // A little latency, so overlapping lookups would show up in maxInFlight.
    setTimeout(() => {
      if (page) res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(page);
      else res.writeHead(404, { "content-type": "text/html" }).end("<title>Not found</title>");
    }, 5);
  });
  let port = 0;
  for (;;) {
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    port = (server.address() as AddressInfo).port;
    if (!RESERVED.has(port)) break;
    await new Promise((resolve) => server.close(resolve));
  }
  return Object.assign(shop, {
    url: (path: string, sub?: string) =>
      `http://${sub ? `${sub}.` : ""}${FIXTURE_HOST}:${port}${path}`,
    close: async () => {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    },
  });
}

/** previewUrl with every guard, plus the one test-mode exception for the fixture shop. */
export const fixtureLookup = (url: string) => previewUrl(url, previewOptions(true));

/** A family with one adult and their list, written under the lock the guard requires. */
export async function seedFamily(db: Db): Promise<TestMember> {
  const familyId = await createFamily(db, "Backfill Family");
  return (await withFamilyWrite(db, familyId, "membership", (tx) => addAdult(tx, familyId)))!;
}

export type WishValues = {
  /** The link itself when left out: the stand-in title the backfill may replace. */
  title?: string;
  url: string | null;
  priceCents?: number | null;
  imageUrl?: string | null;
};

export async function seedWish(db: Db, owner: TestMember, values: WishValues): Promise<ItemId> {
  return (await withFamilyWrite(db, owner.familyId, "write", (tx) =>
    addItem(tx, owner, {
      priceCents: null,
      imageUrl: null,
      ...values,
      title: values.title ?? values.url ?? "Wish",
    }),
  ))!;
}

export async function wishRow(db: Db, id: ItemId) {
  const [row] = await db.select().from(items).where(eq(items.id, id));
  return row;
}

export async function allWishes(db: Db) {
  return db.select().from(items).orderBy(items.seq);
}
