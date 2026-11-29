import { useSyncExternalStore } from "react";

/**
 * Which gift on the page is open, and how far. Only one gift can be untying or showing its detail at a
 * time: picking another one mid-untie replaces it (the last tap wins), so two modal details can never
 * stack. The page is inert behind an open detail, so that's the only moment a second pick can happen.
 *
 * untying: the untie is playing, no opened wish yet (OPEN_AFTER_MS). untied: laid open behind its
 * opened wish. revealed: the opened wish is showing over a bundle that stayed tied (reduced motion).
 */
export type OpenStage = "untying" | "untied" | "revealed";

type OpenGift = { key: string; stage: OpenStage } | null;

let current: OpenGift = null;
const listeners = new Set<() => void>();

function set(next: OpenGift) {
  current = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** This gift's stage, or null while it sits wrapped on the pile. */
export function useOpenStage(key: string): OpenStage | null {
  return useSyncExternalStore(
    subscribe,
    () => (current?.key === key ? current.stage : null),
    () => null,
  );
}

/** Open this gift, closing whichever one was open. */
export function openGift(key: string, stage: "untying" | "revealed"): void {
  set({ key, stage });
}

/** The untie finished: show the detail, unless another gift took over meanwhile. */
export function finishUntie(key: string): void {
  if (current?.key === key && current.stage === "untying") set({ key, stage: "untied" });
}

/** Put this gift back on the pile. A no-op if another gift is the open one. */
export function closeGift(key: string): void {
  if (current?.key === key) set(null);
}
