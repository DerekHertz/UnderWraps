import { Button } from "./Button";
import type { Claim } from "./claim";
import { shortName } from "./gift";
import { Icon } from "./icons";
import { ClaimTag } from "./Tag";

/**
 * The claim control in a gift's detail, for anyone but the list's owner: "I'll get this" on an open
 * wish, Unclaim on yours, and who has it on someone else's. Without handlers (the /dev gallery) the
 * buttons do nothing.
 */
export function ClaimSlot({
  claim,
  ownerName,
  onClaim,
  onUnclaim,
  pending = false,
  notice,
}: {
  claim: Claim;
  ownerName: string;
  onClaim?: () => void;
  onUnclaim?: () => void;
  /** A claim or unclaim is on its way: the buttons wait. */
  pending?: boolean;
  /** Why the last attempt didn't go through, read out when it changes. */
  notice?: string;
}) {
  const fine = "text-center text-label text-ink-2";
  const status = (
    <p role="status" className={fine}>
      {notice}
    </p>
  );
  switch (claim.status) {
    case "open":
      return (
        <>
          <Button onClick={onClaim} disabled={pending}>
            <Icon name="gift" />
            <span>I&apos;ll get this</span>
          </Button>
          <p className={fine}>{shortName(ownerName)} will never see who picked it.</p>
          {notice && status}
        </>
      );
    case "mine":
      return (
        <>
          <ClaimTag claim={claim} size="lg" className="self-start" />
          <Button variant="ghost" onClick={onUnclaim} disabled={pending}>
            Unclaim
          </Button>
          {notice && status}
        </>
      );
    case "other": {
      const name = shortName(claim.claimerName);
      return (
        <>
          <ClaimTag claim={claim} size="lg" className="self-start">
            {name} is getting this
          </ClaimTag>
          <Button disabled>I&apos;ll get this</Button>
          <p className={fine}>{notice ?? `${name} already has it covered. Maybe another wish?`}</p>
        </>
      );
    }
  }
}
