"use client";

import { useState, useTransition } from "react";
import { setBought } from "@/claims/actions";
import { Button } from "@/ui/Button";
import { Icon } from "@/ui/icons";

/** "Bought", pressed or not, for a gift you organize. The action re-renders the list and totals. */
export function BoughtToggle({ itemId, bought }: { itemId: string; bought: boolean }) {
  const [pending, startTransition] = useTransition();
  const [notice, setNotice] = useState<string>();
  return (
    <>
      <Button
        size="sm"
        variant={bought ? "secondary" : "ghost"}
        aria-pressed={bought}
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            setNotice(undefined);
            const result = await setBought(itemId, !bought);
            if (!result.ok) setNotice("This gift is no longer yours to mark.");
          })
        }
      >
        <Icon name={bought ? "check" : "bag"} />
        <span>Bought</span>
      </Button>
      {notice && (
        <p role="status" className="text-label text-ink-2">
          {notice}
        </p>
      )}
    </>
  );
}
