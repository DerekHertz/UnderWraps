"use client";

import { useSyncExternalStore } from "react";
import { readSeason, writeSeason, type Season } from "./season";

function subscribe(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-season"],
  });
  return () => observer.disconnect();
}

/**
 * "Festive touches": a switch (aria-pressed) that turns the Christmas layer on and off. It reflects
 * html[data-season] directly, so it can never disagree with what's on screen.
 */
export function FestiveToggle({ serverSeason = "xmas" }: { serverSeason?: Season }) {
  const season = useSyncExternalStore(subscribe, readSeason, () => serverSeason);
  const on = season === "xmas";
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={() => writeSeason(on ? "off" : "xmas")}
      className="group inline-flex min-h-11 cursor-pointer flex-col items-center gap-1 border-0 bg-transparent px-1.5 text-meta leading-none font-bold text-ink-2 sm:flex-row sm:gap-2 sm:text-aside sm:leading-none"
    >
      <span
        aria-hidden="true"
        className="relative h-[22px] w-[38px] rounded-[11px] bg-line-2 transition-colors duration-200 group-aria-pressed:bg-cobalt motion-reduce:transition-none"
      >
        <span className="absolute top-[3px] left-[3px] size-4 rounded-full bg-white shadow-[0_1px_2px_var(--color-scrim)] transition-transform duration-200 ease-pop group-aria-pressed:translate-x-4 motion-reduce:transition-none" />
      </span>
      <span>Festive touches</span>
    </button>
  );
}
