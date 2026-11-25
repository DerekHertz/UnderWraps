"use client";

import { useState, useTransition } from "react";
import { claimItem, unclaimItem } from "@/claims/actions";
import type { ClaimResult, UnclaimResult } from "@/claims/store";
import type { Claim } from "@/ui/claim";
import { ClaimSlot } from "@/ui/ClaimSlot";

const NOTICES: Record<Exclude<ClaimResult | UnclaimResult, { ok: true }>["reason"], string> = {
  already_claimed: "Someone got there first. Maybe another wish?",
  not_claimer: "Only the person who claimed it can unclaim it.",
  not_found: "This wish is no longer on the list.",
  own_item: "This is your own wish.",
};

/**
 * Claim and Unclaim in a gift's detail. The action re-renders the page, so the tag and buttons
 * follow the server's answer; a refusal leaves a short note.
 */
export function ClaimControl({
  itemId,
  claim,
  ownerName,
}: {
  itemId: string;
  claim: Claim;
  ownerName: string;
}) {
  const [pending, startTransition] = useTransition();
  const [notice, setNotice] = useState<string>();

  function run(action: (itemId: string) => Promise<ClaimResult | UnclaimResult>) {
    setNotice(undefined);
    startTransition(async () => {
      const result = await action(itemId);
      if (!result.ok) setNotice(NOTICES[result.reason]);
    });
  }

  return (
    <ClaimSlot
      claim={claim}
      ownerName={ownerName}
      pending={pending}
      notice={notice}
      onClaim={() => run(claimItem)}
      onUnclaim={() => run(unclaimItem)}
    />
  );
}
