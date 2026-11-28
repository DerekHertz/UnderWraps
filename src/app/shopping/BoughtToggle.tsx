"use client";

import { useState, useTransition } from "react";
import { setBought } from "@/claims/actions";
import { Button } from "@/ui/Button";
import { cx } from "@/ui/cx";
import { Icon } from "@/ui/icons";

/**
 * "Bought", a switch (pressed: a green check; not: an empty circle), for a gift you organize. The
 * action re-renders the list and its totals. It names `claimId`, the claim this list shows, so a
 * list left open across an unclaim and a re-claim gets a 404 instead of marking the new claim.
 */
export function BoughtToggle({
  itemId,
  claimId,
  bought,
}: {
  itemId: string;
  claimId: string;
  bought: boolean;
}) {
  const [pending, startTransition] = useTransition();
  const [notice, setNotice] = useState<string>();
  return (
    <>
      <Button
        size="sm"
        variant="quiet"
        // Over the secondary variant's own border, fill and ink.
        className={cx(bought && "border-primary! bg-primary! text-on-primary!")}
        aria-pressed={bought}
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            setNotice(undefined);
            const result = await setBought(itemId, claimId, !bought);
            if (!result.ok) setNotice("This gift is no longer yours to mark.");
          })
        }
      >
        <Icon name={bought ? "check" : "circle"} />
        <span>Bought</span>
      </Button>
      {notice && (
        <p role="status" className="text-label text-ink-soft">
          {notice}
        </p>
      )}
    </>
  );
}
