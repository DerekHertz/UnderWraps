"use client";

import { useState, type ReactNode } from "react";
import { Segmented } from "../Segmented";

export type PileShow = "all" | "open" | "wrapped";

/**
 * A giver's toolbar over the pile: All / Open / Under wraps, and a line of reassurance beside it.
 * It only hides bundles (bundle.css reads data-show), so the pile itself stays server-rendered.
 */
export function PileFilter({
  counts,
  note,
  children,
}: {
  counts: { all: number; open: number; wrapped: number };
  note: ReactNode;
  children: ReactNode;
}) {
  const [show, setShow] = useState<PileShow>("all");
  return (
    <div data-show={show}>
      <div className="pile-toolbar">
        <Segmented
          label="Show"
          value={show}
          onChange={setShow}
          options={[
            { value: "all", label: `All ${counts.all}` },
            { value: "open", label: `Open ${counts.open}` },
            { value: "wrapped", label: `Under wraps ${counts.wrapped}` },
          ]}
        />
        {note}
      </div>
      {children}
    </div>
  );
}
