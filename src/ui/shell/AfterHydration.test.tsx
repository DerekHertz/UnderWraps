// @vitest-environment jsdom
import { act } from "react";
import { createRoot, hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { AfterHydration } from "./AfterHydration";

// React's act() environment, as @testing-library/react sets it.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function Page() {
  return (
    <main>
      <AfterHydration>
        <a href="/shopping">Shopping</a>
      </AfterHydration>
    </main>
  );
}

let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
});

describe("AfterHydration", () => {
  it("is left out of the server's HTML", () => {
    expect(renderToString(<Page />)).toBe("<main></main>");
  });

  it("shows its children only once hydration is done", async () => {
    const container = document.createElement("div");
    container.innerHTML = renderToString(<Page />);
    document.body.append(container);
    const seen: string[] = [];
    const observer = new MutationObserver(() => seen.push(container.innerHTML));
    observer.observe(container, { childList: true, subtree: true });
    const recoverable: unknown[] = [];
    await act(async () => {
      root = hydrateRoot(container, <Page />, { onRecoverableError: (e) => recoverable.push(e) });
    });
    observer.disconnect();
    // Hydration matched the server's empty <main> (a mismatch would be a recoverable error), and
    // the link was added after it, in one change.
    expect(recoverable).toEqual([]);
    expect(seen).toEqual(['<main><a href="/shopping">Shopping</a></main>']);
    expect(container.querySelector("a")).not.toBeNull();
  });

  it("shows its children in the first render of a page the client mounts", () => {
    const container = document.createElement("div");
    document.body.append(container);
    act(() => {
      root = createRoot(container);
      root.render(<Page />);
    });
    expect(container.innerHTML).toBe('<main><a href="/shopping">Shopping</a></main>');
  });
});
