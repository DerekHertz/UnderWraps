// Opt-in tap timing readout (#89), on with `?navtiming=1`. It records paths and milliseconds only,
// never anything about the person or their data, and keeps them in this tab only.

export const NAV_TIMING_KEY = "navtiming";

export function navTimingOn(search: string, stored: string | null): boolean {
  const flag = new URLSearchParams(search).get(NAV_TIMING_KEY);
  if (flag === "1" || flag === "0") return flag === "1";
  return stored === "1";
}

/** Ms after the tap's pointerdown; null for a moment that never came. */
export type NavSample = {
  to: string;
  tab: number | null;
  shown: number | null;
  done: number | null;
};

export function quantile(values: readonly number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1))];
}

const ms = (v: number | null) => (v === null ? "–" : `${Math.round(v)}`);

export function navTimingLines(samples: readonly NavSample[]): string[] {
  const last = samples.at(-1);
  if (!last) return ["navtiming: tap a tab"];
  const stat = (key: "tab" | "shown" | "done") => {
    const values = samples.map((s) => s[key]).filter((v): v is number => v !== null);
    return `${ms(quantile(values, 0.5))}/${ms(quantile(values, 0.9))}`;
  };
  return [
    `last ${last.to}: tab ${ms(last.tab)} · shown ${ms(last.shown)} · done ${ms(last.done)} ms`,
    `n=${samples.length} p50/p90: tab ${stat("tab")} · shown ${stat("shown")} · done ${stat("done")}`,
  ];
}

const visible = (el: Element) => el.checkVisibility?.() ?? true;
const anyVisible = (doc: Document, selector: string) =>
  Array.from(doc.querySelectorAll(selector)).some(visible);

const GIVE_UP_MS = 10_000;

export function watchNavTaps(win: Window, onSample: (sample: NavSample) => void): () => void {
  const doc = win.document;
  let tapId = 0;
  const onPointerDown = (event: PointerEvent) => {
    const link = (event.target as Element | null)?.closest?.("a[data-tab][href]");
    if (!link) return;
    const to = new URL(link.getAttribute("href") ?? "", win.location.href).pathname;
    const id = ++tapId;
    const t0 = event.timeStamp;
    const mainBefore = Array.from(doc.querySelectorAll("main")).find(visible) ?? null;
    const sample: NavSample = { to, tab: null, shown: null, done: null };
    const frame = (now: number) => {
      if (id !== tapId) return;
      const at = now - t0;
      const here = win.location.pathname === to;
      if (
        sample.tab === null &&
        anyVisible(doc, `a[data-tab][aria-current="page"][href="${to}"]`)
      ) {
        sample.tab = at;
      }
      if (sample.shown === null && here) {
        const main = Array.from(doc.querySelectorAll("main")).find(visible);
        if (main && main !== mainBefore) sample.shown = at;
      }
      if (sample.shown !== null && sample.done === null && !anyVisible(doc, "[data-loading]")) {
        sample.done = at;
      }
      if (
        (sample.shown !== null && sample.done !== null && sample.tab !== null) ||
        at > GIVE_UP_MS
      ) {
        onSample(sample);
        return;
      }
      win.requestAnimationFrame(frame);
    };
    win.requestAnimationFrame(frame);
  };
  doc.addEventListener("pointerdown", onPointerDown, true);
  return () => doc.removeEventListener("pointerdown", onPointerDown, true);
}
