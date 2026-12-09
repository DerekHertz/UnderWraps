// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { Activity } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SESSION_KEY, SessionKey, VIEWER_PATH } from "./SessionKey";

const reload = vi.fn();
beforeEach(() => {
  reload.mockClear();
  window.localStorage.clear();
  document.documentElement.style.removeProperty("visibility");
  vi.stubGlobal("location", { ...window.location, reload });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function anotherTabRecords(value: string) {
  const oldValue = window.localStorage.getItem(SESSION_KEY);
  window.localStorage.setItem(SESSION_KEY, value);
  act(() => {
    window.dispatchEvent(
      new StorageEvent("storage", { key: SESSION_KEY, oldValue, newValue: value }),
    );
  });
}

describe("SessionKey (#97)", () => {
  it("records this page's viewer", () => {
    render(<SessionKey viewer="key-ann" />);
    expect(window.localStorage.getItem(SESSION_KEY)).toBe("key-ann");
    expect(reload).not.toHaveBeenCalled();
  });

  it("reloads, dropping every cached tab, when another tab signs someone else in", () => {
    render(<SessionKey viewer="key-ann" />);
    anotherTabRecords("key-ben");
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("reloads when another tab signs out", () => {
    render(<SessionKey viewer="key-ann" />);
    anotherTabRecords("");
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("stays put when another tab shows the same viewer, or writes something else", () => {
    render(<SessionKey viewer="key-ann" />);
    anotherTabRecords("key-ann");
    act(() => {
      window.dispatchEvent(new StorageEvent("storage", { key: "other", newValue: "x" }));
    });
    expect(reload).not.toHaveBeenCalled();
  });

  it("checks again when the tab comes back into view or out of the back-forward cache", () => {
    render(<SessionKey viewer="key-ann" />);
    // Missed while in the background: no storage event reached this tab.
    window.localStorage.setItem(SESSION_KEY, "key-ben");
    act(() => {
      window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
    });
    expect(reload).toHaveBeenCalledTimes(1);
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it("on the sign-in page, records that nobody is signed in", () => {
    window.localStorage.setItem(SESSION_KEY, "key-ann");
    render(<SessionKey viewer={null} />);
    expect(window.localStorage.getItem(SESSION_KEY)).toBe("");
    anotherTabRecords("key-ben");
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("listens only while its page shows: a page hidden in <Activity> doesn't reload", () => {
    const { rerender } = render(
      <Activity mode="visible">
        <SessionKey viewer="key-ann" />
      </Activity>,
    );
    rerender(
      <Activity mode="hidden">
        <SessionKey viewer="key-ann" />
      </Activity>,
    );
    anotherTabRecords("key-ben");
    expect(reload).not.toHaveBeenCalled();
  });

  it("ignores storage events when storage is blocked", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    render(<SessionKey viewer="key-ann" />);
    act(() => {
      window.dispatchEvent(new StorageEvent("storage", { key: SESSION_KEY, newValue: "key-ben" }));
    });
    expect(reload).not.toHaveBeenCalled();
  });

  it("covers the page before a reload for another viewer", () => {
    render(<SessionKey viewer="key-ann" />);
    anotherTabRecords("key-ben");
    expect(reload).toHaveBeenCalledTimes(1);
    expect(document.documentElement.style.visibility).toBe("hidden");
  });
});

/** Blocks the browser's storage the way a strict privacy setting does: every call throws. */
function blockStorage() {
  for (const method of ["getItem", "setItem", "removeItem", "clear", "key"] as const) {
    vi.spyOn(Storage.prototype, method).mockImplementation(() => {
      throw new DOMException("blocked", "SecurityError");
    });
  }
}

/** The server's answer to "who is this browser's session for now" (src/app/api/viewer/route.ts). */
function serverSays(...answers: (string | "signed-out" | "offline")[]) {
  const fetchMock = vi.fn(async () => {
    const answer = answers.length > 1 ? answers.shift()! : answers[0];
    if (answer === "offline") throw new TypeError("Failed to fetch");
    // The proxy sends a request without a session to sign-in; fetched with redirect: "manual",
    // that is an opaque redirect, status 0.
    if (answer === "signed-out")
      return { ok: false, status: 0, type: "opaqueredirect" } as Response;
    return Response.json({ viewer: answer });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function tabGoes(state: "hidden" | "visible") {
  vi.spyOn(document, "visibilityState", "get").mockReturnValue(state);
  act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
}

const covered = () => document.documentElement.style.visibility === "hidden";

describe("SessionKey with storage blocked (DER-90)", () => {
  beforeEach(() => {
    blockStorage();
  });

  it("asks the server when the tab comes back, and reloads for another viewer", async () => {
    const fetchMock = serverSays("key-ben");
    render(<SessionKey viewer="key-ann" />);
    tabGoes("hidden");
    // Covered as it leaves, so it never shows again before the answer.
    expect(covered()).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
    tabGoes("visible");
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect(covered()).toBe(true);
  });

  it("asks without caching, without following the sign-in redirect", async () => {
    const fetchMock = serverSays("key-ann");
    render(<SessionKey viewer="key-ann" />);
    tabGoes("hidden");
    tabGoes("visible");
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(fetchMock).toHaveBeenCalledWith(
      VIEWER_PATH,
      expect.objectContaining({ cache: "no-store", redirect: "manual" }),
    );
  });

  it("shows the page again when the session is still this page's viewer", async () => {
    serverSays("key-ann");
    render(<SessionKey viewer="key-ann" />);
    tabGoes("hidden");
    expect(covered()).toBe(true);
    tabGoes("visible");
    await vi.waitFor(() => expect(covered()).toBe(false));
    expect(reload).not.toHaveBeenCalled();
  });

  it("reloads when the session was signed out, or the server can't be asked", async () => {
    serverSays("signed-out");
    render(<SessionKey viewer="key-ann" />);
    tabGoes("hidden");
    tabGoes("visible");
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    serverSays("offline");
    tabGoes("hidden");
    tabGoes("visible");
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(2));
  });

  it("checks on focus and on a return from the back-forward cache", async () => {
    serverSays("key-ben");
    render(<SessionKey viewer="key-ann" />);
    act(() => {
      window.dispatchEvent(new FocusEvent("focus"));
    });
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    act(() => {
      window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
    });
    expect(covered()).toBe(true);
    act(() => {
      window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
    });
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(2));
  });

  it("on the sign-in page, reloads once someone has signed in", async () => {
    serverSays("key-ben");
    render(<SessionKey viewer={null} />);
    tabGoes("hidden");
    tabGoes("visible");
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
  });

  it("stops listening, and shows the page, once its page is hidden in <Activity>", async () => {
    const fetchMock = serverSays("key-ben");
    const { rerender } = render(
      <Activity mode="visible">
        <SessionKey viewer="key-ann" />
      </Activity>,
    );
    tabGoes("hidden");
    rerender(
      <Activity mode="hidden">
        <SessionKey viewer="key-ann" />
      </Activity>,
    );
    expect(covered()).toBe(false);
    tabGoes("visible");
    await Promise.resolve();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
  });
});
