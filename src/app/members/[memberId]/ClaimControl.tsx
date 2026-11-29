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
import type { Claim, GroupPerson } from "@/ui/claim";
import { ClaimSlot, type UnclaimConfirm } from "@/ui/ClaimSlot";

type Result = Awaited<
  ReturnType<
    typeof claimItem | typeof unclaimItem | typeof setBought | typeof chipIn | typeof leaveChipIn
  >
>;
type Refusal = Exclude<Exclude<Result, { ok: true }>, { reason: "confirm" }>["reason"];

const NOTICES: Record<Refusal, string> = {
  already_claimed: "Someone got there first. Maybe another wish?",
  own_item: "This is your own wish.",
  not_open: "It isn't open to chip-in any more.",
};

/**
 * The claim controls in a gift's detail. Each action re-renders the page, so the tags and buttons
 * follow the server's answer; a refusal leaves a short note. Unclaiming a bought or group gift asks
 * first, and so does the server if this page was out of date. Every action on a claim names
 * `claimId`, the claim this page shows: one that's gone or no longer the caller's to act on is a
 * 404, never a change to a newer claim on the same wish.
 */
export function ClaimControl({
  itemId,
  claimId,
  claim,
  people,
  ownerName,
}: {
  itemId: string;
  /** The claim on this wish as the page was drawn; null when it was open. */
  claimId: string | null;
  claim: Claim;
  /** Who is in this group gift, when the viewer is one of them: the opened wish's group block. */
  people: GroupPerson[] | null;
  ownerName: string;
}) {
  // Only an open wish has no claim id, and its only control is "I'll get this".
  const seen = claimId ?? "";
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
    run(() => unclaimItem(itemId, seen, confirmed));
  }

  return (
    <ClaimSlot
      claim={claim}
      people={people}
      ownerName={ownerName}
      pending={pending}
      notice={notice}
      confirm={confirm}
      onClaim={() => run(() => claimItem(itemId))}
      onUnclaim={unclaim}
      onCancelUnclaim={() => setConfirm(null)}
      onBought={(bought) => run(() => setBought(itemId, seen, bought))}
      onChipInOpen={(open) => run(() => setChipIn(itemId, seen, open))}
      onChipIn={() => run(() => chipIn(itemId, seen))}
      onLeave={() => run(() => leaveChipIn(itemId, seen))}
    />
  );
}
