// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { Activity } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

// A fresh copy per test, so no test sees the history moves an earlier one made.
let FreshOnReturn: typeof import("./FreshOnReturn").FreshOnReturn;
beforeEach(async () => {
  refresh.mockClear();
  vi.resetModules();
  ({ FreshOnReturn } = await import("./FreshOnReturn"));
});
afterEach(cleanup);

/** Lets the component's deferred look run. */
async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

/** A page the router keeps in <Activity>, as Next does with a page you have left. */
function page(mode: "visible" | "hidden") {
  return (
    <Activity mode={mode}>
      <FreshOnReturn />
    </Activity>
  );
}

describe("FreshOnReturn", () => {
  it("leaves a page alone when it is first opened or reached by a tap", async () => {
    const { rerender } = render(page("visible"));
    await settle();
    rerender(page("hidden"));
    rerender(page("visible"));
    await settle();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("asks the server again when Back or Forward brings the page back", async () => {
    const { rerender } = render(page("visible"));
    await settle();
    rerender(page("hidden"));
    // As in the browser: Next shows the page inside its popstate handler, before ours runs.
    act(() => {
      rerender(page("visible"));
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    await settle();
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("asks again when the browser's back-forward cache restores the document", async () => {
    render(page("visible"));
    await settle();
    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: false }));
    expect(refresh).not.toHaveBeenCalled();
    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});
