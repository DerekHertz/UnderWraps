// The app bar's links are in the page's first HTML, before React owns them. A click on one then is
// the browser's own: a whole page load, not a tab switch (#89, review of #94). This guard, an
// inline script that runs before any of the page's HTML (src/app/layout.tsx), holds such a click
// until the bar's <NavOwner> hydrates and hands it to the router. The links stay on screen, in the
// tab order and in the accessibility tree the whole time. It guards the links in `[data-nav-guard]`
// (the bar's <header>).

/** How long a held click waits for React before it falls back to the browser's page load. */
export const NAV_GUARD_GIVE_UP_MS = 5_000;

export type NavGuard = {
  /** React owns the bar: clicks are its own. */
  owned: boolean;
  /** The address of the click waiting for it, if any. */
  held: string | null;
};

declare global {
  interface Window {
    __navGuard?: NavGuard;
  }
}

/**
 * Holds plain clicks on the bar's links (a mouse, a tap, Enter on a focused link) until
 * `__navGuard.owned`. A click the browser would open elsewhere (a modifier key, another button, a
 * download or another target) is left alone. If React never comes, the held link loads as a page
 * after NAV_GUARD_GIVE_UP_MS, as it would have without the guard.
 *
 * It is sent as its own source (NAV_GUARD_SCRIPT), so it refers to nothing outside itself.
 */
export function installNavGuard(win: Window, giveUpMs: number) {
  if (win.__navGuard) return;
  const guard: NavGuard = { owned: false, held: null };
  win.__navGuard = guard;
  let giveUp: ReturnType<typeof setTimeout> | undefined;
  win.document.addEventListener(
    "click",
    (event) => {
      if (guard.owned || event.defaultPrevented || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const target = event.target as Element | null;
      const link = target?.closest?.("[data-nav-guard] a[href]");
      if (!link || link.hasAttribute("download")) return;
      if ((link.getAttribute("target") ?? "_self") !== "_self") return;
      event.preventDefault();
      const href = link.getAttribute("href")!;
      guard.held = href;
      clearTimeout(giveUp);
      giveUp = setTimeout(() => {
        if (!guard.owned && guard.held === href) win.location.assign(href);
      }, giveUpMs);
    },
    true,
  );
}

/** The guard as an inline script, for the root layout's <head>. */
export const NAV_GUARD_SCRIPT = `(${installNavGuard.toString()})(window,${NAV_GUARD_GIVE_UP_MS})`;
