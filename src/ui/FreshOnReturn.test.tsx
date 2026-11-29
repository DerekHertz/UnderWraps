// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { Activity, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

// A fresh copy per test, so no test sees the history moves an earlier one made. The instrumentation
// hook is Next's own report of each navigation (src/instrumentation-client.ts).
let FreshOnReturn: typeof import("./FreshOnReturn").FreshOnReturn;
let onRouterTransitionStart: typeof import("@/instrumentation-client").onRouterTransitionStart;
beforeEach(async () => {
  refresh.mockClear();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
  vi.resetModules();
  ({ FreshOnReturn } = await import("./FreshOnReturn"));
  ({ onRouterTransitionStart } = await import("@/instrumentation-client"));
  window.history.replaceState(null, "", "/");
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

/** Lets anything the component deferred run. */
function settle(ms = 0) {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

/** What Next and the browser do on a link tap: report a push, then move the URL. */
function tap(path: string) {
  onRouterTransitionStart(path, "push");
  window.history.pushState(null, "", path);
}

/** What they do on Back or Forward: move the URL, fire popstate, and Next reports a traverse. */
function historyMove(path: string) {
  window.history.replaceState(null, "", path);
  window.dispatchEvent(new PopStateEvent("popstate"));
  onRouterTransitionStart(window.location.href, "traverse");
}

type Pages = Record<string, boolean>;

/**
 * The router's pages: each one you have visited stays mounted in <Activity>, as Next keeps them,
 * and only the current one is visible. `claims` pages render FreshOnReturn; others don't.
 */
function app(current: string, visited: Pages) {
  const pages: ReactNode[] = Object.entries(visited).map(([path, claims]) => (
    <Activity key={path} mode={path === current ? "visible" : "hidden"}>
      {claims ? <FreshOnReturn /> : null}
    </Activity>
  ));
  return <>{pages}</>;
}

const MEMBER = "/members/opal";
const SHOPPING = "/shopping";
const MY_LIST = "/my-list";
const PAGES: Pages = { "/": true, [MEMBER]: true, [SHOPPING]: true, [MY_LIST]: false };

describe("FreshOnReturn", () => {
  it("leaves a page alone when it is first opened or reached by a tap", () => {
    const { rerender } = render(app("/", PAGES));
    settle();
    tap(MEMBER);
    rerender(app(MEMBER, PAGES));
    settle();
    tap("/");
    rerender(app("/", PAGES));
    settle(2_000);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("asks the server again, once, when Back or Forward brings the page back", () => {
    const { rerender } = render(app(MEMBER, PAGES));
    tap("/");
    rerender(app("/", PAGES));
    settle();
    // As in the browser: Next shows the page inside its popstate handler.
    act(() => {
      historyMove(MEMBER);
      rerender(app(MEMBER, PAGES));
    });
    settle(5_000);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("still asks when the page shows long after the history move (a busy main thread)", () => {
    const { rerender } = render(app(MEMBER, PAGES));
    tap("/");
    rerender(app("/", PAGES));
    settle();
    historyMove(MEMBER);
    // The restore commits 1.2 s later.
    settle(1_200);
    act(() => rerender(app(MEMBER, PAGES)));
    settle();
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("asks only once when a tap follows straight after Back", () => {
    const { rerender } = render(app(SHOPPING, PAGES));
    tap(MEMBER);
    rerender(app(MEMBER, PAGES));
    settle();
    act(() => {
      historyMove(SHOPPING);
      rerender(app(SHOPPING, PAGES));
    });
    settle(50);
    // A quick tap on to Opal's list: the tap asks the server itself, so no second refresh.
    tap(MEMBER);
    rerender(app(MEMBER, PAGES));
    settle(2_000);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("doesn't carry a Back onto a page without claims over to the next tap", () => {
    const { rerender } = render(app(MY_LIST, PAGES));
    tap(MEMBER);
    rerender(app(MEMBER, PAGES));
    settle();
    act(() => {
      historyMove(MY_LIST);
      rerender(app(MY_LIST, PAGES));
    });
    settle(50);
    tap(SHOPPING);
    rerender(app(SHOPPING, PAGES));
    settle(2_000);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("asks again when the browser's back-forward cache restores the document", () => {
    render(app("/", PAGES));
    settle();
    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: false }));
    expect(refresh).not.toHaveBeenCalled();
    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});
