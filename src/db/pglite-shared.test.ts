import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { sql } from "drizzle-orm";
import { openSharedPglite } from "./pglite";

const dirs: string[] = [];
afterEach(async () => {
  for (const dir of dirs.splice(0)) {
    await (await openSharedPglite(dir)).$client.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

function tempDir() {
  const dir = path.join(mkdtempSync(path.join(tmpdir(), "gift-app-pglite-")), "data");
  dirs.push(dir);
  return dir;
}

// Opening a PGlite and migrating it takes seconds on a slow disk.
describe("openSharedPglite", { timeout: 60_000 }, () => {
  it("returns one database per data directory", async () => {
    const dir = tempDir();
    const [a, b] = await Promise.all([openSharedPglite(dir), openSharedPglite(dir)]);
    expect(a).toBe(b);
    expect(await openSharedPglite(path.join(dir, "..", "data"))).toBe(a);
    expect(await openSharedPglite(tempDir())).not.toBe(a);
  });

  it("is shared by every copy of the module, as in next dev's separate bundles", async () => {
    const dir = tempDir();
    const first = await openSharedPglite(dir);
    vi.resetModules();
    const { openSharedPglite: openAgain } = await import("./pglite");
    const second = await openAgain(dir);
    expect(second).toBe(first);

    await first.execute(sql`create table shared_probe (n int)`);
    await first.execute(sql`insert into shared_probe values (1)`);
    const rows = await second.execute(sql`select n from shared_probe`);
    expect(rows.rows).toEqual([{ n: 1 }]);
  });
});
