// `pnpm backfill:previews` (#98) on PGlite, against a local fixture shop. The family lock guard
// trigger is on for every test, so any write the backfill made without its family's lock would
// fail it. The two-session cases (waiting on the lock) are in ./backfill.postgres.test.ts.
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/db";
import { createTestDb, type PgliteDb } from "@/db/pglite";
import { items } from "@/db/schema";
import type { TestMember } from "@/db/test-fixtures";
import { installFamilyLockGuard } from "@/db/test-family-lock";
import {
  backfillPreviews,
  formatReport,
  isPlaceholderTitle,
  type BackfillOptions,
} from "./backfill";
import { runBackfillCli, type CliDeps } from "./backfill-cli";
import {
  allWishes,
  editWish,
  fixtureLookup,
  openShop,
  SECRET_QUERY,
  seedFamily,
  seedWish,
  wishRow,
  type Shop,
} from "./test-backfill-shop";

let db: PgliteDb;
let shop: Shop;
let owner: TestMember;

beforeAll(async () => {
  db = await createTestDb();
  await installFamilyLockGuard(db);
  shop = await openShop();
}, 30_000);
afterAll(async () => {
  await shop?.close();
  await db?.$client.close();
});
beforeEach(async () => {
  await db.execute(sql`truncate users, families cascade`);
  shop.requests.length = 0;
  shop.maxInFlight = 0;
  owner = await seedFamily(db);
});

const run = (options: Partial<BackfillOptions> = {}) =>
  backfillPreviews(db, {
    apply: false,
    lookup: fixtureLookup,
    delayMs: 0,
    sleep: async () => {},
    ...options,
  });

describe("what fills", () => {
  it("fills only empty fields: a typed price or picture stays as it is", async () => {
    const bare = await seedWish(db, owner, { title: shop.url("/full"), url: shop.url("/full") });
    const priced = await seedWish(db, owner, {
      title: "Mug for Dad",
      url: shop.url("/full"),
      priceCents: 1000,
    });
    const pictured = await seedWish(db, owner, {
      url: shop.url("/full"),
      imageUrl: "https://img.example.test/mine.jpg",
    });

    const report = await run({ apply: true });

    expect(await wishRow(db, bare)).toMatchObject({
      title: "Trail mug",
      priceCents: 2499,
      imageUrl: "https://cdn.example.test/mug.jpg",
    });
    expect(await wishRow(db, priced)).toMatchObject({
      title: "Mug for Dad",
      priceCents: 1000,
      imageUrl: "https://cdn.example.test/mug.jpg",
    });
    expect(await wishRow(db, pictured)).toMatchObject({
      title: "Trail mug",
      priceCents: 2499,
      imageUrl: "https://img.example.test/mine.jpg",
    });
    expect(report.wishes).toEqual([
      expect.objectContaining({
        id: bare,
        outcome: "filled",
        fields: ["title", "price", "picture"],
      }),
      expect.objectContaining({ id: priced, outcome: "filled", fields: ["picture"] }),
      expect.objectContaining({ id: pictured, outcome: "filled", fields: ["title", "price"] }),
    ]);
  });

  it("never looks up a wish with no link or nothing empty", async () => {
    const noLink = await seedWish(db, owner, { title: "Socks", url: null });
    const complete = await seedWish(db, owner, {
      title: "Mug",
      url: shop.url("/full"),
      priceCents: 500,
      imageUrl: "https://img.example.test/mug.jpg",
    });
    const before = await allWishes(db);

    const report = await run({ apply: true });

    expect(shop.requests).toEqual([]);
    expect(report).toMatchObject({ scanned: 1, complete: 1, wishes: [] });
    expect(await allWishes(db)).toEqual(before);
    expect((await wishRow(db, noLink)).title).toBe("Socks");
    expect((await wishRow(db, complete)).priceCents).toBe(500);
  });

  it("keeps every typed title, and fills only blank ones or the wish's own link", async () => {
    const url = shop.url("/full");
    const typed = ["Trail mug for Dad", "mug", "https://other.example.test/mug", "  Big mug  "];
    const typedIds = [];
    for (const title of typed) typedIds.push(await seedWish(db, owner, { title, url }));
    // Titles can't be blank (items_title_length), so a stand-in is the link itself. (A bare
    // "shop.../full" is one too for an https link: see the next test.)
    const stand_ins = [url, ` ${url} `];
    const standInIds = [];
    for (const title of stand_ins) standInIds.push(await seedWish(db, owner, { title, url }));

    await run({ apply: true });

    for (const [i, id] of typedIds.entries()) {
      const row = await wishRow(db, id);
      expect(row.title).toBe(typed[i]);
      // The empty fields beside a typed title still fill.
      expect(row.priceCents).toBe(2499);
    }
    for (const id of standInIds) expect((await wishRow(db, id)).title).toBe("Trail mug");
  });

  it("treats only a blank title or the link itself as a stand-in", () => {
    const url = "https://shop.example.test/p/mug?id=1";
    expect(isPlaceholderTitle("", url)).toBe(true);
    expect(isPlaceholderTitle("  ", url)).toBe(true);
    expect(isPlaceholderTitle(url, url)).toBe(true);
    expect(isPlaceholderTitle("shop.example.test/p/mug?id=1", url)).toBe(true);
    expect(isPlaceholderTitle("Mug", url)).toBe(false);
    expect(isPlaceholderTitle("shop.example.test", url)).toBe(false);
    expect(isPlaceholderTitle("https://shop.example.test/p/other", url)).toBe(false);
  });
});

describe("dry run and apply", () => {
  it("a dry run reports what it would set and writes nothing", async () => {
    const id = await seedWish(db, owner, { title: shop.url("/full"), url: shop.url("/full") });
    const socks = await seedWish(db, owner, { title: "Socks", url: shop.url("/no-price") });
    const before = await allWishes(db);
    const transactions = vi.spyOn(db, "transaction");

    let configs: unknown[];
    let report: Awaited<ReturnType<typeof run>>;
    try {
      report = await run();
      configs = transactions.mock.calls.map(([, config]) => config);
    } finally {
      transactions.mockRestore();
    }

    expect(await allWishes(db)).toEqual(before);
    // Only the scan's, and it is read only.
    expect(configs).toEqual([{ accessMode: "read only" }]);
    expect(report.apply).toBe(false);
    expect(report.wishes).toEqual([
      expect.objectContaining({ id, outcome: "would-fill", fields: ["title", "price", "picture"] }),
      expect.objectContaining({ id: socks, outcome: "would-fill", fields: ["picture"] }),
    ]);
  });

  it("--apply twice: the second run changes nothing", async () => {
    await seedWish(db, owner, { title: shop.url("/full"), url: shop.url("/full") });
    await seedWish(db, owner, { title: "Socks", url: shop.url("/no-price") });
    await seedWish(db, owner, { url: shop.url("/empty") });

    const first = await run({ apply: true });
    expect(first.wishes.map((w) => w.outcome)).toEqual(["filled", "filled", "nothing-found"]);
    const afterFirst = await allWishes(db);

    const second = await run({ apply: true });

    expect(await allWishes(db)).toEqual(afterFirst);
    expect(second.wishes.some((w) => w.outcome === "filled")).toBe(false);
    // Socks still has no price and "" still has no title: looked up again, nothing to write.
    expect(second.wishes.map((w) => w.outcome)).toEqual(["nothing-found", "nothing-found"]);
    expect(second.complete).toBe(1);
  });

  it("a failed lookup leaves the wish exactly as it was", async () => {
    const ids = [
      await seedWish(db, owner, { url: shop.url("/gone") }), // 404
      await seedWish(db, owner, { url: shop.url("/empty") }), // nothing on the page
      await seedWish(db, owner, { url: "https://10.0.0.1/admin" }), // refused
    ];
    const before = await allWishes(db);
    const throwing = vi.fn(async (url: string) => {
      if (url.includes("/empty")) throw new Error("lookup blew up");
      return fixtureLookup(url);
    });

    const report = await run({ apply: true, lookup: throwing });

    expect(await allWishes(db)).toEqual(before);
    expect(report.wishes).toEqual(
      ids.map((id) => expect.objectContaining({ id, outcome: "nothing-found", fields: [] })),
    );
  });

  it("an edit that lands between the lookup and the write wins", async () => {
    const id = await seedWish(db, owner, { url: shop.url("/full") });
    const report = await run({
      apply: true,
      lookup: async (url) => {
        const found = await fixtureLookup(url);
        // Someone types a title and a price while the page loads.
        await db.transaction(async (tx) => {
          await tx.execute(
            sql`select set_config('app.family_lock', ${`1:write:${owner.familyId}`}, true)`,
          );
          await tx.update(items).set({ title: "Typed", priceCents: 700 }).where(eq(items.id, id));
        });
        return found;
      },
    });
    expect(await wishRow(db, id)).toMatchObject({
      title: "Typed",
      priceCents: 700,
      imageUrl: "https://cdn.example.test/mug.jpg",
    });
    expect(report.wishes).toEqual([expect.objectContaining({ fields: ["picture"] })]);
  });
});

describe("the family lock", () => {
  it("every write holds its family's lock: the guard rejects one that doesn't", async () => {
    const id = await seedWish(db, owner, { url: shop.url("/full") });
    // The guard is live: the same write without the lock fails.
    const unlocked = await db
      .update(items)
      .set({ priceCents: 1 })
      .where(eq(items.id, id))
      .then(
        () => null,
        (e: unknown) => ((e as Error).cause ?? e) as { hint?: string },
      );
    expect(unlocked?.hint).toBe("family_lock_guard");

    const report = await run({ apply: true });
    expect(report.wishes).toEqual([expect.objectContaining({ outcome: "filled" })]);
    expect((await wishRow(db, id)).priceCents).toBe(2499);
  });

  it("takes the family lock in the ordinary write mode, one transaction per wish", async () => {
    const other = await seedFamily(db);
    await seedWish(db, owner, { url: shop.url("/full") });
    await seedWish(db, other, { url: shop.url("/full") });
    const held: string[] = [];
    const transaction = db.transaction.bind(db);
    const spy = vi.spyOn(db, "transaction").mockImplementation(((fn: (tx: Db) => unknown) =>
      transaction(async (tx) => {
        const result = await fn(tx as unknown as Db);
        const [row] = (
          await tx.execute(sql`select current_setting('app.family_lock', true) as held`)
        ).rows as { held: string }[];
        held.push(row.held);
        return result;
      })) as typeof db.transaction);

    await run({ apply: true }).finally(() => spy.mockRestore());

    // The scan's transaction (no lock), then one per wish.
    expect(held).toHaveLength(3);
    expect(held.filter(Boolean).sort()).toEqual(
      [`1:write:${owner.familyId}`, `1:write:${other.familyId}`].sort(),
    );
  });
});

describe("the app's schema, whatever the session's search_path (#100 review, round 3)", () => {
  it("reads and writes public.items when the session's search_path finds another items first", async () => {
    // Codex's probe: a login role whose search_path resolved `items` to its own schema's table.
    const id = await seedWish(db, owner, { url: shop.url("/full") });
    await db.execute(sql`create schema decoy`);
    await db.execute(sql`create table decoy.items (like public.items including defaults)`);
    await db.execute(sql`set search_path = decoy, public`);
    try {
      const dry = await run();
      expect(dry.wishes).toEqual([expect.objectContaining({ id, outcome: "would-fill" })]);
      const applied = await run({ apply: true });
      expect(applied.wishes).toEqual([expect.objectContaining({ id, outcome: "filled" })]);
      const [row] = (await db.execute(sql`select count(*)::int as n from decoy.items`)).rows as {
        n: number;
      }[];
      expect(row.n).toBe(0);
    } finally {
      await db.execute(sql`set search_path = public`);
      await db.execute(sql`drop schema decoy cascade`);
    }
    expect((await wishRow(db, id)).priceCents).toBe(2499);
  });
});

describe("being polite to shops", () => {
  it("looks up one page at a time, waiting between lookups", async () => {
    for (let i = 0; i < 3; i++) {
      await seedWish(db, owner, { url: shop.url("/full") });
    }
    const sleep = vi.fn(async () => {});
    await run({ delayMs: 1234, sleep });
    expect(shop.requests).toHaveLength(3);
    expect(shop.maxInFlight).toBe(1);
    expect(sleep.mock.calls).toEqual([[1234], [1234]]);
  });

  it("stops the run at the first wish whose host reached its limit", async () => {
    const a = [];
    for (let i = 0; i < 3; i++) {
      a.push(await seedWish(db, owner, { url: shop.url("/full") }));
    }
    await seedWish(db, owner, { url: shop.url("/full", "other") });

    const report = await run({ perHostLimit: 2 });

    // The other host's wish comes after the stop, so it waits for the resumed run.
    expect(shop.requests).toHaveLength(2);
    expect(report.wishes.map((w) => [w.id, w.outcome])).toEqual([
      [a[0], "would-fill"],
      [a[1], "would-fill"],
    ]);
    expect(report.resumeFrom).toBe((await wishRow(db, a[2])).seq);
    expect(report.scanned).toBe(2);
  });
});

describe("an edit that lands during the lookup (#100 review)", () => {
  it("a link changed mid-run gets nothing from the old link's page", async () => {
    const id = await seedWish(db, owner, { url: shop.url("/full") });
    const report = await run({
      apply: true,
      lookup: async (url) => {
        const found = await fixtureLookup(url);
        // Someone points the wish at another product while the old page loads.
        await editWish(db, owner, id, { url: shop.url("/no-price"), title: "Socks" });
        return found;
      },
    });
    expect(await wishRow(db, id)).toMatchObject({
      url: shop.url("/no-price"),
      title: "Socks",
      priceCents: null,
      imageUrl: null,
    });
    expect(report.wishes).toEqual([
      expect.objectContaining({ id, outcome: "changed-meanwhile", fields: [] }),
    ]);
  });

  it("a price cleared mid-run stays cleared; the fields the lookup proposed still fill", async () => {
    const id = await seedWish(db, owner, {
      title: "Mug for Dad",
      url: shop.url("/full"),
      priceCents: 1000,
    });
    const report = await run({
      apply: true,
      lookup: async (url) => {
        const found = await fixtureLookup(url);
        await editWish(db, owner, id, { priceCents: null });
        return found;
      },
    });
    expect(await wishRow(db, id)).toMatchObject({
      title: "Mug for Dad",
      priceCents: null,
      imageUrl: "https://cdn.example.test/mug.jpg",
    });
    expect(report.wishes).toEqual([
      expect.objectContaining({ id, outcome: "filled", fields: ["picture"] }),
    ]);
  });
});

describe("resuming past the per-host limit (#100 review)", () => {
  it("25 pages with nothing, then a fillable 26th on the same host: --from reaches it", async () => {
    const empty = [];
    for (let i = 0; i < 25; i++) empty.push(await seedWish(db, owner, { url: shop.url("/empty") }));
    const last = await seedWish(db, owner, { url: shop.url("/full") });

    const first = await run({ apply: true });
    expect(first.wishes).toHaveLength(25);
    expect(first.wishes.every((w) => w.outcome === "nothing-found")).toBe(true);
    expect((await wishRow(db, last)).priceCents).toBeNull();
    expect(first.resumeFrom).toBe((await wishRow(db, last)).seq);
    expect(formatReport(first).join("\n")).toContain(`--from ${first.resumeFrom}`);

    // The same run again starts over and stops at the same place.
    const again = await run({ apply: true });
    expect(again.resumeFrom).toBe(first.resumeFrom);

    shop.requests.length = 0;
    const resumed = await run({ apply: true, from: first.resumeFrom });
    expect(shop.requests).toEqual(["/full"]);
    expect(resumed.wishes).toEqual([
      expect.objectContaining({
        id: last,
        outcome: "filled",
        fields: ["title", "price", "picture"],
      }),
    ]);
    expect(resumed.resumeFrom).toBeUndefined();
    expect((await wishRow(db, last)).priceCents).toBe(2499);
    expect(formatReport(resumed).join("\n")).not.toContain("--from");
  });
});

describe("resuming never repeats a lookup (#100 review, round 2)", () => {
  it("host B after a capped host A is looked up once across the run and its resume", async () => {
    // Codex's probe: more wishes on A than its limit, then a wish on B that finds nothing. The old
    // run skipped A's extra wish, went on to look B up, and printed --from at A's wish, so the
    // resumed run looked B up again.
    const a = [];
    for (let i = 0; i < 3; i++) a.push(await seedWish(db, owner, { url: shop.url("/empty") }));
    await seedWish(db, owner, { url: shop.url("/empty", "other") });

    const lookups = new Map<string, number>();
    const lookup: BackfillOptions["lookup"] = (url) => {
      const host = new URL(url).hostname;
      lookups.set(host, (lookups.get(host) ?? 0) + 1);
      return fixtureLookup(url);
    };
    const hostA = new URL(shop.url("/")).hostname;
    const hostB = new URL(shop.url("/", "other")).hostname;

    const first = await run({ apply: true, perHostLimit: 2, lookup });
    const from = Number(/--from (\d+)/.exec(formatReport(first).join("\n"))?.[1]);
    expect(from).toBe((await wishRow(db, a[2])).seq);

    const resumed = await run({ apply: true, perHostLimit: 2, lookup, from });
    expect(resumed.resumeFrom).toBeUndefined();
    expect(lookups.get(hostB)).toBe(1);
    expect(lookups.get(hostA)).toBe(3);
  });
});

describe("the printed report", () => {
  const DATABASE_URL = "postgres://owner:hunter2-secret@ep-quiet.db.example.test/neondb";

  async function cli(argv: string[], openDb: CliDeps["openDb"] = async () => db) {
    const lines: string[] = [];
    const code = await runBackfillCli({
      argv,
      env: { DATABASE_URL, AUTH_SECRET: "auth-secret-value" },
      loadEnv: () => ({ files: [], env: { DATABASE_URL, AUTH_SECRET: "auth-secret-value" } }),
      openDb,
      closeDb: async () => {},
      lookup: fixtureLookup,
      log: (line) => lines.push(line),
      delayMs: 0,
    });
    return { code, out: lines.join("\n") };
  }

  it("--from resumes the scan at that position", async () => {
    const skipped = await seedWish(db, owner, { url: shop.url("/full") });
    const kept = await seedWish(db, owner, { url: shop.url("/full") });
    const { code, out } = await cli(["--from", String((await wishRow(db, kept)).seq)]);
    expect(code).toBe(0);
    expect(out).toContain(kept);
    expect(out).not.toContain(skipped);
    for (const bad of [["--from"], ["--from", "0"], ["--from", "x"], ["--from", "-1"]]) {
      expect((await cli(bad)).code).toBe(2);
    }
  });

  it("names wishes by id and links by host: no full link, title, or secret", async () => {
    const titled = shop.url(`/full?${SECRET_QUERY}`);
    const ids = [
      await seedWish(db, owner, { title: titled, url: titled }),
      await seedWish(db, owner, { title: "Dad's secret gift", url: shop.url("/no-price") }),
      await seedWish(db, owner, { url: shop.url("/gone") }),
    ];

    for (const argv of [[], ["--apply"]]) {
      const { code, out } = await cli(argv);
      expect(code).toBe(0);
      for (const id of ids) expect(out).toContain(id);
      expect(out).toContain("shop.fixture.test");
      for (const leak of [
        "http://",
        "/full",
        "/no-price",
        "/gone",
        SECRET_QUERY,
        "Dad's secret gift",
        "Trail mug",
        "cdn.example.test",
        "hunter2",
        DATABASE_URL,
        "ep-quiet",
        "auth-secret-value",
      ]) {
        expect(out).not.toContain(leak);
      }
    }
  });

  it("a database error prints its kind, never its message", async () => {
    const { code, out } = await cli([], async () => {
      throw Object.assign(new Error(`connect failed for ${DATABASE_URL}`), { code: "ENOTFOUND" });
    });
    expect(code).toBe(1);
    expect(out).toContain("Error (code ENOTFOUND)");
    expect(out).not.toContain("hunter2");
    expect(out).not.toContain("ep-quiet");
  });

  it("refuses unknown arguments before opening the database", async () => {
    const openDb = vi.fn(async () => db as Db);
    const { code, out } = await cli(["--aply"], openDb);
    expect(code).toBe(2);
    expect(openDb).not.toHaveBeenCalled();
    expect(out).toContain("Usage");
  });
});
