import { describe, expect, it } from "vitest";
import { selectDriver } from "./index";

describe("selectDriver", () => {
  it("uses Neon when DATABASE_URL is set", () => {
    expect(selectDriver({ DATABASE_URL: "postgres://user:pass@db.example.test/app" })).toBe("neon");
  });

  it("uses PGlite when DATABASE_URL is unset", () => {
    expect(selectDriver({})).toBe("pglite");
    expect(selectDriver({ DATABASE_URL: "" })).toBe("pglite");
  });

  it("refuses PGlite in a Vercel production deploy", () => {
    expect(() => selectDriver({ VERCEL_ENV: "production" })).toThrow(/DATABASE_URL/);
  });
});
