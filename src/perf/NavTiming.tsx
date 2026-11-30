"use client";

import { useEffect, useState } from "react";
import {
  NAV_TIMING_KEY,
  navTimingLines,
  navTimingOn,
  type NavSample,
  watchNavTaps,
} from "./tapTiming";

function storedSwitch(): string | null {
  try {
    return window.sessionStorage.getItem(NAV_TIMING_KEY);
  } catch {
    return null;
  }
}

function storeSwitch(on: boolean) {
  try {
    if (on) window.sessionStorage.setItem(NAV_TIMING_KEY, "1");
    else window.sessionStorage.removeItem(NAV_TIMING_KEY);
  } catch {
    // Storage blocked: the readout lasts until the next full page load.
  }
}

/**
 * The tap timing readout (src/perf/tapTiming.ts): nothing at all unless this tab was opened with
 * `?navtiming=1`. Read once, on the first page this tab loads; the tabs drop the query, so the
 * choice is kept for the tab in sessionStorage.
 */
export function NavTiming() {
  const [samples, setSamples] = useState<NavSample[] | null>(null);
  useEffect(() => {
    const on = navTimingOn(window.location.search, storedSwitch());
    storeSwitch(on);
    if (!on) return;
    // Turned on from outside React (the address), once, when the page first mounts.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSamples([]);
    return watchNavTaps(window, (sample) => setSamples((all) => [...(all ?? []), sample]));
  }, []);
  if (samples === null) return null;
  return (
    <div
      aria-hidden="true"
      data-navtiming=""
      className="pointer-events-none fixed top-0 right-0 left-0 z-50 bg-black/80 px-2 py-1 font-mono text-[11px] leading-tight text-white"
    >
      {navTimingLines(samples).map((line) => (
        <div key={line}>{line}</div>
      ))}
    </div>
  );
}
