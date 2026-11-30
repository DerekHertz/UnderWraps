import { beforeEach, describe, expect, it, vi } from "vitest";

const connection = vi.hoisted(() => vi.fn(async () => {}));
const updateTag = vi.hoisted(() => vi.fn());
const auth = vi.hoisted(() => vi.fn());
vi.mock("next/server", () => ({ connection }));
vi.mock("next/cache", () => ({ updateTag }));
vi.mock("@/auth/index", () => ({ auth }));
vi.mock("@/db", () => ({ getDb: () => Promise.reject(new Error("no database in this suite")) }));

const {
  insideViewerCache,
  inViewerCache,
  refreshTabs,
  TAB_STALE_SECONDS,
  VIEWER_TABS_TAG,
  viewerKey,
} = await import("./tabCache");
const { getCurrentUser } = await import("@/auth/current");

beforeEach(() => {
  connection.mockClear();
  updateTag.mockClear();
  auth.mockReset();
  auth.mockResolvedValue({ user: { id: "user-1", name: "Ann", email: "ann@example.test" } });
});

describe("a tab's private cache (#97)", () => {
  it("is known only inside inViewerCache, however deep the awaits go", async () => {
    expect(insideViewerCache()).toBe(false);
    const seen = await inViewerCache(async () => {
      await Promise.resolve();
      return new Promise<boolean>((resolve) => setTimeout(() => resolve(insideViewerCache()), 0));
    });
    expect(seen).toBe(true);
    expect(insideViewerCache()).toBe(false);
  });

  it("lasts Next's minimum for the App Shell, so a tab link prefetches its data", () => {
    // cacheLife: "at least 5 minutes for the content to be included in the route's App Shell".
    expect(TAB_STALE_SECONDS).toBe(300);
  });
});

describe("getCurrentUser", () => {
  // React's cache() lasts one render: each import of current.ts here is a fresh one.
  it("waits for a request outside a tab's cache, so a session is never prerendered", async () => {
    vi.resetModules();
    const { getCurrentUser: fresh } = await import("@/auth/current");
    expect(await fresh()).toMatchObject({ id: "user-1" });
    expect(connection).toHaveBeenCalledTimes(1);
  });

  it("reads the same session inside one, where Next refuses connection()", async () => {
    vi.resetModules();
    const { getCurrentUser: fresh } = await import("@/auth/current");
    const { inViewerCache: inside } = await import("./tabCache");
    expect(await inside(() => fresh())).toMatchObject({ id: "user-1" });
    expect(connection).not.toHaveBeenCalled();
    expect(auth).toHaveBeenCalledTimes(1);
  });

  it("is still null when signed out, inside or not", async () => {
    auth.mockResolvedValue(null);
    expect(await inViewerCache(() => getCurrentUser())).toBeNull();
  });
});

describe("refreshTabs", () => {
  it("expires the tabs' tag, which makes the browser drop every cached tab and prefetch", () => {
    refreshTabs();
    expect(updateTag).toHaveBeenCalledExactlyOnceWith(VIEWER_TABS_TAG);
  });
});

describe("viewerKey", () => {
  it("tells two people apart and is the same for one", () => {
    expect(viewerKey("user-1")).toBe(viewerKey("user-1"));
    expect(viewerKey("user-1")).not.toBe(viewerKey("user-2"));
  });

  it("says nothing about who it is", () => {
    const key = viewerKey("7f3c2a9e-1d4b-4c8e-9a6f-0b5d2e8c1a7f");
    expect(key).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(key).not.toContain("7f3c2a9e");
  });
});
