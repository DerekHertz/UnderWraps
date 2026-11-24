import { Button } from "@/ui/Button";
import type { Claim } from "@/ui/claim";
import { shortName } from "@/ui/gift";
import { Icon } from "@/ui/icons";
import { ClaimTag } from "@/ui/Tag";

/**
 * A stand-in for the claim control (#9) so the detail sheet can be reviewed in every state. The
 * buttons do nothing: claiming is #9's job.
 */
export function DemoClaimSlot({ claim, ownerName }: { claim: Claim; ownerName: string }) {
  const fine = "text-center text-label text-ink-2";
  switch (claim.status) {
    case "open":
      return (
        <>
          <Button>
            <Icon name="gift" />
            <span>I&apos;ll get this</span>
          </Button>
          <p className={fine}>{shortName(ownerName)} will never see who picked it.</p>
        </>
      );
    case "mine":
      return (
        <>
          <ClaimTag claim={claim} size="lg" className="self-start" />
          <Button variant="ghost">Unclaim</Button>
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
          <p className={fine}>{name} already has it covered. Maybe another wish?</p>
        </>
      );
    }
  }
}
