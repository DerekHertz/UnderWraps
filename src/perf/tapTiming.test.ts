// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { navTimingLines, navTimingOn, quantile, watchNavTaps, type NavSample } from "./tapTiming";

describe("navTimingOn", () => {
  it("is off unless asked for", () => {
    expect(navTimingOn("", null)).toBe(false);
    expect(navTimingOn("?other=1", null)).toBe(false);
  });
  it("follows the address, then what the tab chose", () => {
    expect(navTimingOn("?navtiming=1", null)).toBe(true);
    expect(navTimingOn("", "1")).toBe(true);
    expect(navTimingOn("?navtiming=0", "1")).toBe(false);
    expect(navTimingOn("?navtiming=yes", null)).toBe(false);
  });
});

describe("quantile", () => {
  it("takes the nearest rank", () => {
    const tens = [100, 10, 90, 20, 80, 30, 70, 40, 60, 50];
    expect(quantile(tens, 0.5)).toBe(50);
    expect(quantile(tens, 0.9)).toBe(90);
    expect(quantile([], 0.5)).toBeNull();
  });
});

describe("navTimingLines", () => {
  it("shows the last tap and the running p50/p90, in ms and paths only", () => {
    const samples: NavSample[] = [
      { to: "/shopping", tab: 12, shown: 14, done: 160 },
      { to: "/", tab: 9.6, shown: 11, done: null },
    ];
    expect(navTimingLines(samples)).toEqual([
      "last /: tab 10 · shown 11 · done – ms",
      "n=2 p50/p90: tab 10/12 · shown 11/14 · done 160/160",
    ]);
    expect(navTimingLines([])).toEqual(["navtiming: tap a tab"]);
  });
});

/** This document and address, with frames that run only when the test steps them. */
function fakeWindow(frames: FrameRequestCallback[]): Window {
  const requestAnimationFrame = (cb: FrameRequestCallback) => frames.push(cb);
  return { document, location: window.location, requestAnimationFrame } as unknown as Window;
}

describe("watchNavTaps", () => {
  let stop = () => {};
  afterEach(() => {
    stop();
    document.body.innerHTML = "";
    window.history.replaceState(null, "", "/");
  });

  it("times a tab tap: current tab, new page shown, skeleton gone", () => {
    const frames: FrameRequestCallback[] = [];
    const win = fakeWindow(frames);
    const samples: NavSample[] = [];
    stop = watchNavTaps(win, (s) => samples.push(s));
    document.body.innerHTML = `
      <nav aria-label="Main"><a href="/" data-tab>Family</a><a href="/shopping" data-tab>Shopping</a></nav>
      <main id="old"></main>`;
    const link = document.querySelector('a[href="/shopping"]')!;
    const tap = new PointerEvent("pointerdown", { bubbles: true });
    link.dispatchEvent(tap);
    const step = (at: number) => frames.shift()!(tap.timeStamp + at);

    // The router has moved and the bar marks the tab, but the old page is still the one on screen.
    window.history.pushState(null, "", "/shopping");
    link.setAttribute("aria-current", "page");
    step(8);
    expect(samples).toEqual([]);
    // The new page's skeleton.
    document.body.innerHTML = `
      <nav aria-label="Main"><a href="/" data-tab>Family</a><a href="/shopping" data-tab aria-current="page">Shopping</a></nav>
      <main><div role="status" data-loading="">Loading</div></main>`;
    step(16);
    expect(samples).toEqual([]);
    // Its content.
    document.querySelector("[data-loading]")!.remove();
    step(150);
    expect(samples).toEqual([{ to: "/shopping", tab: 8, shown: 16, done: 150 }]);
    expect(frames).toEqual([]);
  });

  it("times the desktop Account disc, which is outside the main navigation", () => {
    const frames: FrameRequestCallback[] = [];
    const win = fakeWindow(frames);
    const samples: NavSample[] = [];
    stop = watchNavTaps(win, (s) => samples.push(s));
    document.body.innerHTML = `
      <nav aria-label="Main"><a href="/" data-tab>Family</a></nav>
      <a href="/account" aria-label="Account" class="me" data-tab></a>
      <main id="old"></main>`;
    const disc = document.querySelector("a.me")!;
    const tap = new PointerEvent("pointerdown", { bubbles: true });
    disc.dispatchEvent(tap);
    window.history.pushState(null, "", "/account");
    disc.setAttribute("aria-current", "page");
    document.querySelector("main")!.replaceWith(document.createElement("main"));
    frames.shift()!(tap.timeStamp + 20);
    expect(samples).toEqual([{ to: "/account", tab: 20, shown: 20, done: 20 }]);
  });

  it("ignores taps outside the app bar's links", () => {
    const frames: FrameRequestCallback[] = [];
    const win = fakeWindow(frames);
    stop = watchNavTaps(win, () => {});
    document.body.innerHTML = `<a href="/shopping">Shopping</a>`;
    document.querySelector("a")!.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    expect(frames).toEqual([]);
  });
});
