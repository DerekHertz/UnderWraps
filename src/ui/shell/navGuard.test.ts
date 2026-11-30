// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installNavGuard, NAV_GUARD_GIVE_UP_MS, NAV_GUARD_SCRIPT } from "./navGuard";

/** A fresh window-like global for one test: this document, its own guard and location. */
function fakeWindow() {
  const assign = vi.fn();
  return { win: { document, location: { assign } } as unknown as Window, assign };
}

/** Clicks `el` as the browser would; true if something prevented the page load. */
function click(el: Element, init: MouseEventInit = {}) {
  const event = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0, ...init });
  el.dispatchEvent(event);
  return event.defaultPrevented;
}

// Each install listens on this document for good, so every test uses a new document body and its
// own guard object, and turns its listener off by marking it owned afterwards.
let guards: Window[] = [];
beforeEach(() => {
  vi.useFakeTimers();
  document.body.innerHTML = `
    <header data-nav-guard>
      <a href="/my-list">My list</a>
      <a href="/shopping" download>Shopping</a>
      <a href="/account" target="_blank">Account</a>
    </header>
    <a href="/elsewhere">Elsewhere</a>`;
});
afterEach(() => {
  for (const win of guards) win.__navGuard!.owned = true;
  guards = [];
  vi.useRealTimers();
});
function install() {
  const { win, assign } = fakeWindow();
  installNavGuard(win, NAV_GUARD_GIVE_UP_MS);
  guards.push(win);
  return { guard: win.__navGuard!, assign };
}
const link = (name: string) =>
  [...document.querySelectorAll("a")].find((a) => a.textContent === name)!;

describe("the app bar's click guard (#94)", () => {
  it("holds a click on a bar link until React owns it", () => {
    const { guard } = install();
    expect(click(link("My list"))).toBe(true);
    expect(guard.held).toBe("/my-list");
    // The latest click is the one that counts.
    click(link("My list"));
    expect(guard).toEqual({ owned: false, held: "/my-list" });
  });

  it("leaves a click alone once React owns the bar", () => {
    const { guard } = install();
    guard.owned = true;
    expect(click(link("My list"))).toBe(false);
    expect(guard.held).toBeNull();
  });

  it("leaves alone clicks the browser opens elsewhere, and links outside the bar", () => {
    const { guard } = install();
    expect(click(link("My list"), { metaKey: true })).toBe(false);
    expect(click(link("My list"), { ctrlKey: true })).toBe(false);
    expect(click(link("My list"), { shiftKey: true })).toBe(false);
    expect(click(link("My list"), { button: 1 })).toBe(false);
    expect(click(link("Shopping"))).toBe(false);
    expect(click(link("Account"))).toBe(false);
    expect(click(link("Elsewhere"))).toBe(false);
    expect(guard.held).toBeNull();
  });

  it("loads the page after all if React never comes", () => {
    const { assign } = install();
    click(link("My list"));
    vi.advanceTimersByTime(NAV_GUARD_GIVE_UP_MS - 1);
    expect(assign).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(assign).toHaveBeenCalledWith("/my-list");
  });

  it("doesn't load the page once React has taken the click", () => {
    const { guard, assign } = install();
    click(link("My list"));
    guard.owned = true;
    guard.held = null;
    vi.advanceTimersByTime(NAV_GUARD_GIVE_UP_MS);
    expect(assign).not.toHaveBeenCalled();
  });

  it("is a script that stands on its own", () => {
    const win = { document, location: { assign: vi.fn() } } as unknown as Window;
    new Function("window", NAV_GUARD_SCRIPT)(win);
    guards.push(win);
    expect(click(link("My list"))).toBe(true);
    expect(win.__navGuard).toEqual({ owned: false, held: "/my-list" });
  });
});
