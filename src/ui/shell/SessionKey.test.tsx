// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { Activity } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SESSION_KEY, SessionKey } from "./SessionKey";

const reload = vi.fn();
beforeEach(() => {
  reload.mockClear();
  window.localStorage.clear();
  vi.stubGlobal("location", { ...window.location, reload });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** What another tab of the app does when it shows a page: records its viewer's key. */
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

  it("does nothing when storage is blocked", () => {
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
});
