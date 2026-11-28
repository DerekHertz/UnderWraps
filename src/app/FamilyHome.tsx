import Link from "next/link";
import type { FamilyId, MemberId } from "@/db/ids";
import { KIDS_PATH } from "@/kids/paths";
import { managedBy, wishCount } from "@/lists/labels";
import type { MemberCard } from "@/lists/listView";
import { MY_LIST_PATH, memberPath } from "@/lists/paths";
import { getHome } from "@/lists/queries";
import { SHOPPING_PATH } from "@/claims/paths";
import { buttonClasses } from "@/ui/Button";
import { cx } from "@/ui/cx";
import { Icon } from "@/ui/icons";
import { MiniBundle } from "@/ui/MiniBundle";

/** The family home: your own list first, then everyone else's, and the way to invite more people. */
export async function FamilyHome({ familyId }: { familyId: FamilyId }) {
  const { family, home } = await getHome(familyId);
  const lede =
    home.others.length === 0
      ? "Just you so far. Invite the family and their lists show up here."
      : `${home.others.length + 1} people. Open anyone's list to see what they're wishing for.`;
  const managesKids = home.others.some(
    (card) => card.kind === "kid" && card.managers.some((m) => m.id === home.me.id),
  );
  return (
    <main className="mx-auto grid w-full max-w-[1240px] content-start gap-8 px-4 pt-4 pb-16 laptop:grid-cols-[minmax(0,1fr)_340px] laptop:gap-x-14 laptop:px-12 laptop:pt-8 laptop:pb-24">
      <section className="grid gap-2 laptop:col-span-2">
        {/* A family name can be one long word: break it anywhere rather than run off a phone. */}
        <h1 className="wrap-anywhere">The {family.name} family</h1>
        <p className="text-lead text-ink-2">{lede}</p>
        {/* The phone header has no room for a sixth item (#52), so the shopping list lives here,
            where everyone lands, and on the account page. */}
        <Link
          href={SHOPPING_PATH}
          className={cx(buttonClasses("secondary", "sm"), "mt-1 justify-self-start")}
        >
          <Icon name="bag" />
          <span>My shopping list</span>
        </Link>
      </section>
      <section aria-labelledby="members-heading" className="grid content-start gap-2">
        <div className="flex flex-wrap items-center justify-between gap-x-3">
          <h2 id="members-heading" className="font-display text-section">
            Everyone
          </h2>
          {/* Kids don't sign in: the adult who adds a kid keeps their list (#6). */}
          <Link
            href={KIDS_PATH}
            className="-mr-1.5 inline-flex min-h-11 items-center gap-1 font-bold text-ink-2 no-underline"
          >
            <span>{managesKids ? "Kids I manage" : "Add a kid"}</span>
            <Icon name={managesKids ? "forward" : "plus"} />
          </Link>
        </div>
        <ul aria-label="Family members" className="grid laptop:grid-cols-2 laptop:gap-x-7">
          <MemberRow card={home.me} href={MY_LIST_PATH} viewerId={home.me.id} mine />
          {home.others.map((card) => (
            <MemberRow key={card.id} card={card} href={memberPath(card.id)} viewerId={home.me.id} />
          ))}
        </ul>
      </section>
      <section className="grid content-start gap-3 self-start rounded-lg bg-cobalt-pale p-[18px]">
        <div>
          <h2 className="font-display text-section">Someone missing?</h2>
          <p className="mt-0.5 text-label wrap-anywhere text-ink-2">
            Drop the invite link in the family chat. It only works for the {family.name} family.
          </p>
        </div>
        <Link href="/settings" className={buttonClasses("secondary")}>
          <Icon name="copy" />
          <span>Get invite link</span>
        </Link>
      </section>
    </main>
  );
}

/** One person: avatar, name (yours reads "My list"), kid badge, and how many wishes they have. */
function MemberRow({
  card,
  href,
  viewerId,
  mine = false,
}: {
  card: MemberCard;
  href: string;
  viewerId: MemberId;
  mine?: boolean;
}) {
  const kid = card.kind === "kid";
  return (
    <li className="border-b-2 border-line">
      <Link
        href={href}
        className="flex min-h-[72px] items-center gap-4 py-2 text-ink no-underline"
        data-member={mine ? "me" : kid ? "kid" : "adult"}
      >
        <MiniBundle personId={card.id} name={card.displayName} />
        <span className="grid min-w-0 flex-1">
          <span className="truncate font-bold">{mine ? "My list" : card.displayName}</span>
          {(mine || kid) && (
            <span className="flex min-w-0 items-center gap-1.5 text-aside text-ink-2">
              {kid && (
                <span className="rounded-pill bg-new-bg px-[7px] text-meta font-bold text-new-ink">
                  Kid
                </span>
              )}
              <span className="truncate">
                {mine ? card.displayName : managedBy(card.managers, viewerId)}
              </span>
            </span>
          )}
        </span>
        <span className="shrink-0 text-aside text-ink-2">{wishCount(card.itemCount)}</span>
        <Icon name="forward" />
      </Link>
    </li>
  );
}
