import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import { getCurrentUser } from "@/auth/current";
import { viewerKey } from "@/perf/tabCache";
import { SessionKey } from "@/ui/shell/SessionKey";

vi.mock("@/auth/current", () => ({ getCurrentUser: vi.fn() }));
vi.mock("next/cache", () => ({ updateTag: vi.fn() }));

const { ViewerSessionKey } = await import("./ViewerSessionKey");

const APP = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.dirname(APP);

/** Every page and not-found under src/app. */
function landings(dir = APP): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return landings(full);
    return /^(page|not-found)\.tsx$/.test(name) ? [full] : [];
  });
}

/** A relative or `@/` import of `from`, as a file, if it is one of the app's own modules. */
function resolveImport(from: string, specifier: string): string | null {
  const base = specifier.startsWith("@/")
    ? path.join(SRC, specifier.slice(2))
    : specifier.startsWith(".")
      ? path.resolve(path.dirname(from), specifier)
      : null;
  if (!base) return null;
  return [`${base}.tsx`, `${base}.ts`, path.join(base, "index.tsx")].find(existsSync) ?? null;
}

const PUBLISHES = /<(SignedInHeader|ViewerSessionKey|SessionKey)\b/;

/** Whether `file`, or a component it renders from the app's own modules, records the viewer. */
function publishesViewer(file: string, seen = new Set<string>()): boolean {
  if (seen.has(file)) return false;
  seen.add(file);
  const source = readFileSync(file, "utf8");
  if (PUBLISHES.test(source)) return true;
  return [...source.matchAll(/from "([^"]+)"/g)].some(([, specifier]) => {
    const target = resolveImport(file, specifier);
    return target !== null && target.endsWith(".tsx") && publishesViewer(target, seen);
  });
}

// Pages that never read a session: the design gallery's fixtures, and the e2e seed form, which
// shows nobody's data. Everything else is somewhere a sign-in can land.
const NO_SESSION = ["dev/ui/page.tsx", "dev/ui/import/page.tsx", "dev/ui/list/page.tsx"]
  .concat(["dev/ui/owner/page.tsx", "test/seed-list/page.tsx"])
  .map((p) => path.join(APP, p));

describe("the viewer's key on every landing (#97)", () => {
  it("is recorded by every page and not-found a sign-in can come back to", () => {
    const pages = landings();
    expect(pages).toContain(path.join(APP, "join", "[token]", "page.tsx"));
    const missing = pages
      .filter((p) => !NO_SESSION.includes(p) && !publishesViewer(p))
      .map((p) => path.relative(APP, p).replaceAll("\\", "/"));
    expect(missing).toEqual([]);
    // The allowance stays honest: none of those pages reads who's signed in.
    for (const p of NO_SESSION) expect(readFileSync(p, "utf8")).not.toMatch(/getCurrent|auth\(/);
  });

  it("records the signed-in viewer's key, and nothing when signed out", async () => {
    vi.mocked(getCurrentUser).mockResolvedValueOnce({
      id: "user-ben",
      name: "Ben",
      email: "ben@example.test",
      image: null,
    });
    const signedIn = await ViewerSessionKey();
    expect(signedIn?.type).toBe(SessionKey);
    expect(signedIn?.props).toEqual({ viewer: viewerKey("user-ben") });

    vi.mocked(getCurrentUser).mockResolvedValueOnce(null);
    expect(await ViewerSessionKey()).toBeNull();
  });
});
