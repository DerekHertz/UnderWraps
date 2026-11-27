"use client";

import { useState, useTransition } from "react";
import {
  chipIn,
  claimItem,
  leaveChipIn,
  setBought,
  setChipIn,
  unclaimItem,
} from "@/claims/actions";
import type {
  ChipInResult,
  ClaimResult,
  LeaveChipInResult,
  OrganizerResult,
  UnclaimResult,
} from "@/claims/store";
import type { Claim } from "@/ui/claim";
import { ClaimSlot, type UnclaimConfirm } from "@/ui/ClaimSlot";

type Result = ClaimResult | UnclaimResult | OrganizerResult | ChipInResult | LeaveChipInResult;
type Refusal = Exclude<Exclude<Result, { ok: true }>, { reason: "confirm" }>["reason"];

const NOTICES: Record<Refusal, string> = {
  already_claimed: "Someone got there first. Maybe another wish?",
  not_claimer: "Only the person who claimed it can do that.",
  not_found: "This wish is no longer on the list.",
  own_item: "This is your own wish.",
  not_open: "It isn't open to chip-in any more.",
  organizer: "It's your own claim: unclaim it instead.",
  not_in: "You're not in on this one any more.",
};

/**
 * The claim controls in a gift's detail. Each action re-renders the page, so the tags and buttons
 * follow the server's answer; a refusal leaves a short note. Unclaiming a bought or group gift asks
 * first, and so does the server if this page was out of date.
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
  const [confirm, setConfirm] = useState<UnclaimConfirm | null>(null);

  function run(action: () => Promise<Result>) {
    setNotice(undefined);
    startTransition(async () => {
      const result = await action();
      if (result.ok) setConfirm(null);
      else if (result.reason === "confirm") setConfirm(result);
      else {
        setConfirm(null);
        setNotice(NOTICES[result.reason]);
      }
    });
  }

  function unclaim(confirmed: boolean) {
    const mine = claim.status === "mine" ? claim : null;
    const others = (mine?.group?.count ?? 1) - 1;
    if (!confirmed && mine && (mine.bought || others > 0)) {
      setConfirm({ bought: mine.bought, contributors: others });
      return;
    }
    run(() => unclaimItem(itemId, confirmed));
  }

  return (
    <ClaimSlot
      claim={claim}
      ownerName={ownerName}
      pending={pending}
      notice={notice}
      confirm={confirm}
      onClaim={() => run(() => claimItem(itemId))}
      onUnclaim={unclaim}
      onCancelUnclaim={() => setConfirm(null)}
      onBought={(bought) => run(() => setBought(itemId, bought))}
      onChipInOpen={(open) => run(() => setChipIn(itemId, open))}
      onChipIn={() => run(() => chipIn(itemId))}
      onLeave={() => run(() => leaveChipIn(itemId))}
    />
  );
}
