// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { Activity } from "react";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { resetTabForTests, SESSION_KEY, SessionKey, VIEWER_PATH } from "./SessionKey";

const reload = vi.fn();
beforeEach(() => {
  reload.mockClear();
  resetTabForTests();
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

  it("leaves the page shown once its page is hidden in <Activity>, until the tab leaves view", async () => {
    // Review 4: with no guard showing, the tab still covers as it leaves and, with no page's guard
    // to ask for it on its return, reloads covered instead of asking.
    const fetchMock = serverSays("key-ben");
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
    expect(covered()).toBe(false);
    tabGoes("hidden");
    tabGoes("visible");
    await Promise.resolve();
    expect(covered()).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect(covered()).toBe(true);
  });

  it("keeps covered, and reloads, a page hidden in <Activity> while the tab is away", async () => {
    // Review 3: the cover belongs to the tab, so a guard going away never shows it unchecked.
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
    expect(covered()).toBe(true);
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    tabGoes("visible");
    await Promise.resolve();
    expect(covered()).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

/** A server answer the test hands back when it chooses, to order answers against tab changes. */
function answerLater() {
  let answer!: (viewer: string) => void;
  const response = new Promise<Response>((resolve) => {
    answer = (viewer) => resolve(Response.json({ viewer }));
  });
  return { response, answer };
}

/** The server answers each request with the next of `answers`, in the order they were asked. */
function serverAnswersLater(count: number) {
  const answers = Array.from({ length: count }, answerLater);
  let asked = 0;
  const fetchMock = vi.fn(async () => answers[asked++].response);
  vi.stubGlobal("fetch", fetchMock);
  return { fetchMock, answers };
}

/** Holds the handoff timer until the test advances it, so an answer can be ordered before it. */
function holdTimers() {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  onTestFinished(() => {
    vi.useRealTimers();
  });
}

/** Lets every settled answer run its callbacks. */
async function settle() {
  await act(async () => {
    for (let i = 0; i < 5; i += 1) await Promise.resolve();
  });
}

describe("SessionKey with storage blocked: answers that come late (DER-90 review 2)", () => {
  beforeEach(() => {
    blockStorage();
  });

  it("trusts only the answer to the latest check: an older one never uncovers the page", async () => {
    // Ben's tab asks; it goes to the background before the answer, Ann signs in elsewhere, and
    // the tab comes back. The first answer, for Ben, arrives last of all its checks' answers.
    const { fetchMock, answers } = serverAnswersLater(2);
    render(<SessionKey viewer="key-ben" />);
    tabGoes("hidden");
    tabGoes("visible");
    tabGoes("hidden");
    tabGoes("visible");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    answers[0].answer("key-ben");
    await settle();
    expect(covered()).toBe(true);
    expect(reload).not.toHaveBeenCalled();
    answers[1].answer("key-ann");
    await settle();
    expect(reload).toHaveBeenCalledTimes(1);
    expect(covered()).toBe(true);
  });

  it("drops an answer that arrives after the tab left view again", async () => {
    const { answers } = serverAnswersLater(1);
    render(<SessionKey viewer="key-ann" />);
    tabGoes("hidden");
    tabGoes("visible");
    tabGoes("hidden");
    answers[0].answer("key-ben");
    await settle();
    expect(reload).not.toHaveBeenCalled();
    expect(covered()).toBe(true);
  });

  it("does nothing more with an answer that arrives after its page went away", async () => {
    // Review 3: going away mid-check, with no page after it, keeps the cover and reloads.
    holdTimers();
    const { answers } = serverAnswersLater(2);
    const { unmount } = render(<SessionKey viewer="key-ann" />);
    tabGoes("hidden");
    tabGoes("visible");
    unmount();
    expect(covered()).toBe(true);
    // Review 4: the answer comes before the handoff timer, and still does nothing: a page that
    // takes over gets the whole handoff.
    answers[0].answer("key-ben");
    await settle();
    expect(reload).not.toHaveBeenCalled();
    expect(covered()).toBe(true);
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect(covered()).toBe(true);
  });

  it("keeps the page covered once its reload has started", async () => {
    const { answers } = serverAnswersLater(2);
    const { unmount } = render(<SessionKey viewer="key-ann" />);
    act(() => {
      window.dispatchEvent(new FocusEvent("focus"));
    });
    answers[0].answer("key-ben");
    await settle();
    expect(reload).toHaveBeenCalledTimes(1);
    // A later check, or the page going away, never shows it again before the reload lands.
    act(() => {
      window.dispatchEvent(new FocusEvent("focus"));
    });
    answers[1].answer("key-ann");
    await settle();
    expect(covered()).toBe(true);
    unmount();
    expect(covered()).toBe(true);
  });

  it("covers the page before a check on focus, and uncovers it for the same viewer", async () => {
    const { answers } = serverAnswersLater(1);
    render(<SessionKey viewer="key-ann" />);
    expect(covered()).toBe(false);
    act(() => {
      window.dispatchEvent(new FocusEvent("focus"));
    });
    expect(covered()).toBe(true);
    answers[0].answer("key-ann");
    await settle();
    expect(covered()).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });

  it("covers the page before a check on a return from the back-forward cache", () => {
    serverAnswersLater(1);
    render(<SessionKey viewer="key-ann" />);
    act(() => {
      window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
    });
    expect(covered()).toBe(true);
  });

  it("covers a page whose guard starts while the tab is in the background", () => {
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    serverAnswersLater(1);
    render(<SessionKey viewer="key-ann" />);
    expect(covered()).toBe(true);
  });

  it("leaves the page shown when its window only loses focus", () => {
    const fetchMock = serverSays("key-ann");
    render(<SessionKey viewer="key-ann" />);
    act(() => {
      window.dispatchEvent(new FocusEvent("blur"));
    });
    expect(covered()).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("SessionKey with storage blocked: a server that doesn't answer (DER-90 review 2)", () => {
  beforeEach(() => {
    blockStorage();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  /** A request that never answers unless its signal aborts it, as fetch does. */
  function serverHangs() {
    const fetchMock = vi.fn(
      (_path: string, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () =>
            reject(new DOMException("aborted", "AbortError")),
          );
        }),
    );
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  }

  it("gives up after its deadline and reloads the page, still covered", async () => {
    const fetchMock = serverHangs();
    render(<SessionKey viewer="key-ann" />);
    tabGoes("hidden");
    tabGoes("visible");
    expect(fetchMock).toHaveBeenCalledWith(
      VIEWER_PATH,
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(4_900);
    });
    expect(reload).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    expect(reload).toHaveBeenCalledTimes(1);
    expect(covered()).toBe(true);
    expect(fetchMock.mock.calls[0][1]?.signal?.aborted).toBe(true);
  });

  it("gives up on an answer whose body never arrives", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, json: () => new Promise(() => {}) }) as Response),
    );
    render(<SessionKey viewer="key-ann" />);
    tabGoes("hidden");
    tabGoes("visible");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_100);
    });
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("asks again on the next return while an earlier request still hangs", async () => {
    const fetchMock = vi.fn(
      (() => {
        let calls = 0;
        return async () => {
          calls += 1;
          if (calls === 1) return new Promise<Response>(() => {});
          return Response.json({ viewer: "key-ann" });
        };
      })(),
    );
    vi.stubGlobal("fetch", fetchMock);
    render(<SessionKey viewer="key-ann" />);
    tabGoes("hidden");
    tabGoes("visible");
    tabGoes("hidden");
    tabGoes("visible");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await settle();
    expect(covered()).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });
});

/** Two pages of one tab, as the router keeps them: the one showing, and one cached in <Activity>. */
function twoPages(showing: "earlier" | "later", earlier: string, later: string) {
  return (
    <>
      <Activity mode={showing === "earlier" ? "visible" : "hidden"}>
        <SessionKey viewer={earlier} />
      </Activity>
      <Activity mode={showing === "later" ? "visible" : "hidden"}>
        <SessionKey viewer={later} />
      </Activity>
    </>
  );
}

/** Every change to the cover, however brief: a flash shows here even when it ends covered. */
function watchCover() {
  const observer = new MutationObserver(() => {});
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["style"] });
  return () => {
    const changes = observer.takeRecords().length;
    observer.disconnect();
    return changes;
  };
}

describe("SessionKey with storage blocked: Back during a check (DER-90 review 3)", () => {
  beforeEach(() => {
    blockStorage();
  });

  it("keeps the page covered when Back shows a cached page mid-check, until that page's own check", async () => {
    // Ben's tab, two pages deep. Ann comes back to it and a check starts; before the answer she
    // presses Back, and the router shows Ben's earlier page from its cache.
    const { fetchMock, answers } = serverAnswersLater(2);
    const { rerender } = render(twoPages("later", "key-ben", "key-ben"));
    tabGoes("hidden");
    tabGoes("visible");
    expect(covered()).toBe(true);
    rerender(twoPages("earlier", "key-ben", "key-ben"));
    expect(covered()).toBe(true);
    // The cached page asks for itself; the answer to the check it replaced counts for nothing.
    expect(fetchMock).toHaveBeenCalledTimes(2);
    answers[0].answer("key-ben");
    await settle();
    expect(covered()).toBe(true);
    answers[1].answer("key-ann");
    await settle();
    expect(reload).toHaveBeenCalledTimes(1);
    expect(covered()).toBe(true);
  });

  it("shows the cached page once its own check says it is still its viewer's", async () => {
    const { answers } = serverAnswersLater(2);
    const { rerender } = render(twoPages("later", "key-ben", "key-ben"));
    tabGoes("hidden");
    tabGoes("visible");
    rerender(twoPages("earlier", "key-ben", "key-ben"));
    answers[1].answer("key-ben");
    await settle();
    expect(covered()).toBe(false);
    answers[0].answer("key-ann");
    await settle();
    expect(reload).not.toHaveBeenCalled();
    expect(covered()).toBe(false);
  });

  it("reloads, covered, when a page made for someone else than the tab's viewer shows", async () => {
    // Ben's tab; Back brings out a page that was refreshed for Ann after the switch (or Forward one
    // still cached for Ben in a tab that became Ann's). Either way it holds two people's pages.
    const fetchMock = serverSays("key-ann");
    const { rerender } = render(twoPages("later", "key-ann", "key-ben"));
    expect(covered()).toBe(false);
    rerender(twoPages("earlier", "key-ann", "key-ben"));
    expect(covered()).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
    await settle();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(covered()).toBe(true);
  });

  it("reloads, covered, when a cached page mid-check is refreshed for someone else", async () => {
    // As in the browser: Back shows Ben's cached page, and its refresh (FreshOnReturn) renders it
    // again for Ann, whose session it now is, before the check answers.
    const { answers } = serverAnswersLater(3);
    const { rerender } = render(twoPages("later", "key-ben", "key-ben"));
    tabGoes("hidden");
    tabGoes("visible");
    rerender(twoPages("earlier", "key-ben", "key-ben"));
    rerender(twoPages("earlier", "key-ann", "key-ben"));
    expect(reload).toHaveBeenCalledTimes(1);
    expect(covered()).toBe(true);
    for (const pending of answers) pending.answer("key-ann");
    await settle();
    expect(covered()).toBe(true);
  });

  it("moves between pages of a shown, checked tab without a cover or a request", async () => {
    const fetchMock = serverSays("key-ann");
    const { rerender } = render(twoPages("later", "key-ann", "key-ann"));
    const changes = watchCover();
    rerender(twoPages("earlier", "key-ann", "key-ann"));
    rerender(twoPages("later", "key-ann", "key-ann"));
    await settle();
    expect(changes()).toBe(0);
    expect(covered()).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("keeps covered, and reloads, a page whose guard goes away mid-check with none after it", async () => {
    const { answers } = serverAnswersLater(1);
    const { unmount } = render(<SessionKey viewer="key-ann" />);
    tabGoes("hidden");
    tabGoes("visible");
    unmount();
    expect(covered()).toBe(true);
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    // Its late answer, even for the same viewer, shows nothing before the reload lands.
    answers[0].answer("key-ann");
    await settle();
    expect(reload).toHaveBeenCalledTimes(1);
    expect(covered()).toBe(true);
  });

  it("drops a mismatching answer that arrives after the page was hidden for the back-forward cache", async () => {
    const { answers } = serverAnswersLater(1);
    render(<SessionKey viewer="key-ann" />);
    act(() => {
      window.dispatchEvent(new FocusEvent("focus"));
    });
    act(() => {
      window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
    });
    answers[0].answer("key-ben");
    await settle();
    expect(reload).not.toHaveBeenCalled();
    expect(covered()).toBe(true);
  });

  it("drops a matching answer that arrives before the handoff to the next page", async () => {
    // Review 4: a reply while no page's guard shows must not reload before the next page's guard.
    holdTimers();
    const { fetchMock, answers } = serverAnswersLater(2);
    const first = render(<SessionKey viewer="key-ann" />);
    tabGoes("hidden");
    tabGoes("visible");
    first.unmount();
    answers[0].answer("key-ann");
    await settle();
    expect(reload).not.toHaveBeenCalled();
    render(<SessionKey viewer="key-ann" />);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    answers[1].answer("key-ann");
    await settle();
    expect(reload).not.toHaveBeenCalled();
    expect(covered()).toBe(false);
  });

  it("drops a matching answer that arrives after the page was hidden for the back-forward cache", async () => {
    const { answers } = serverAnswersLater(1);
    render(<SessionKey viewer="key-ann" />);
    act(() => {
      window.dispatchEvent(new FocusEvent("focus"));
    });
    act(() => {
      window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
    });
    answers[0].answer("key-ann");
    await settle();
    expect(covered()).toBe(true);
  });
});

/** From now on, whether `<html>` was ever shown: every style it had, not only the last. */
function watchShown() {
  const observer = new MutationObserver(() => {});
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["style"],
    attributeOldValue: true,
  });
  let shown = !covered();
  return () => {
    for (const record of observer.takeRecords()) {
      if (!record.oldValue?.includes("visibility: hidden")) shown = true;
    }
    return shown || !covered();
  };
}

describe("SessionKey with storage blocked: between two pages (DER-90 review 4)", () => {
  beforeEach(() => {
    blockStorage();
  });

  /**
   * Ann's checked tab moves on; the next page's loading shell shows before its guard. In that gap
   * she switches away, Ben signs in elsewhere, and she comes back, then presses Back to her cached
   * page. With `answer` for the server's reply.
   */
  function leaveAndReturnBetweenPages() {
    const { fetchMock, answers } = serverAnswersLater(1);
    const { unmount } = render(<SessionKey viewer="key-ann" />);
    unmount();
    expect(covered()).toBe(false);
    tabGoes("hidden");
    expect(covered()).toBe(true);
    const shown = watchShown();
    tabGoes("visible");
    expect(fetchMock).not.toHaveBeenCalled();
    render(<SessionKey viewer="key-ann" />);
    // The cached page asks before anything shows.
    expect(fetchMock).toHaveBeenCalledTimes(1);
    return { shown, answer: answers[0].answer };
  }

  it("keeps the tab covered, and checks when the next page's guard comes, reloading for another viewer", async () => {
    const { shown, answer } = leaveAndReturnBetweenPages();
    answer("key-ben");
    await settle();
    expect(reload).toHaveBeenCalledTimes(1);
    expect(shown()).toBe(false);
  });

  it("shows the next page only once its check says it is still its viewer's", async () => {
    const { shown, answer } = leaveAndReturnBetweenPages();
    await settle();
    expect(shown()).toBe(false);
    answer("key-ann");
    await settle();
    expect(covered()).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });

  it("reloads, covered, when no page's guard comes after the tab returns", async () => {
    const fetchMock = serverSays("key-ann");
    const { unmount } = render(<SessionKey viewer="key-ann" />);
    unmount();
    act(() => {
      window.dispatchEvent(new FocusEvent("focus"));
    });
    expect(covered()).toBe(true);
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect(covered()).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
