"use client";

import { useSyncExternalStore } from "react";
import { cx } from "../cx";
import { daysToChristmas, daysToChristmasLine } from "./winter";

const noChange = () => () => {};

function todaysLine(): string {
  const now = new Date();
  return daysToChristmasLine(
    daysToChristmas({ year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate() }),
  );
}

/**
 * "27 days to Christmas", counted from the viewer's own calendar date, so it never disagrees with
 * their clock across a time zone. The server doesn't know that date, so the line arrives with
 * hydration. Part of the winter layer.
 */
export function DaysToChristmas({ className }: { className?: string }) {
  const line = useSyncExternalStore(noChange, todaysLine, () => null);
  return <span className={cx("xmas", className)}>{line}</span>;
}
