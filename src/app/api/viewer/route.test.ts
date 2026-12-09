import { describe, expect, it, vi } from "vitest";
import { getCurrentUser } from "@/auth/current";
import { viewerKey } from "@/perf/tabCache";

vi.mock("@/auth/current", () => ({ getCurrentUser: vi.fn() }));

const { GET } = await import("./route");

describe("GET /api/viewer", () => {
  it("answers with the session's opaque viewer key and nothing else, never cached", async () => {
    vi.mocked(getCurrentUser).mockResolvedValue({
      id: "user-ann",
      name: "Ann Whitfield",
      email: "ann@example.test",
      image: null,
    });
    const response = await GET();
    expect(await response.json()).toEqual({ viewer: viewerKey("user-ann") });
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });

  it("answers with an empty key when nobody is signed in", async () => {
    vi.mocked(getCurrentUser).mockResolvedValue(null);
    expect(await (await GET()).json()).toEqual({ viewer: "" });
  });
});
