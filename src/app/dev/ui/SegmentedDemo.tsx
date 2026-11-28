"use client";

import { useState } from "react";
import { Segmented } from "@/ui/Segmented";

/** The segmented control, live, for the gallery. */
export function SegmentedDemo() {
  const [value, setValue] = useState<"all" | "open" | "wrapped">("all");
  return (
    <Segmented
      label="Show"
      value={value}
      onChange={setValue}
      options={[
        { value: "all", label: "All 7" },
        { value: "open", label: "Open 3" },
        { value: "wrapped", label: "Under wraps 4" },
      ]}
    />
  );
}
