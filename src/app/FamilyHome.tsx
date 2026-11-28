import Link from "next/link";
import { SHOPPING_PATH } from "@/claims/paths";
import type { ShoppingList } from "@/claims/totals";
import type { FamilyId, MemberId } from "@/db/ids";
import { ADD_PATH } from "@/drafts/paths";
import { KIDS_PATH } from "@/kids/paths";
import { managedBy, wishCount } from "@/lists/labels";
import type { MemberCard, OtherMemberCard } from "@/lists/listView";
import { MY_LIST_PATH, memberPath } from "@/lists/paths";
import { getHome } from "@/lists/queries";
import { buttonClasses } from "@/ui/Button";
import { Card } from "@/ui/Card";
import { PersonBundle } from "@/ui/cloth/PersonBundle";
import { joinNames } from "@/ui/claim";
import { cx } from "@/ui/cx";
import { shortName } from "@/ui/gift";
import { Icon } from "@/ui/icons";
import { Band, SnowSheet } from "@/ui/shell/Band";

/**
 * The family home (mockups/under-wraps-r2/home.html): the family's name on the night sky, then
 * everyone as rows of bundles, and a rail with what you're getting, your own list and the invite.
 * On desktop the rail is a sticky 340px column; on a phone it comes first, the invite last.
 *
 * Owner privacy: your own row says only how many wishes you have. "Still open" and "you're getting"
 * are only ever about other people's lists (the home view gives your own card no such field).
 */
export async function FamilyHome({ familyId }: { familyId: FamilyId }) {
  const { family, home, shopping } = await getHome(familyId);
  const adults = home.others.filter((card) => card.kind === "adult");
  const kids = home.others.filter((card) => card.kind === "kid");
  const people = home.others.length + 1;
  const lede =
    home.others.length === 0
      ? "Just you so far. Invite the family and their lists show up here."
      : `${people} people, one secret list. Open anyone's to see what they're hoping for.`;
  const managesKids = kids.some((card) => managesKid(card, home.me.id));
  const gettingFor = new Map(shopping.people.map((p) => [p.id, p.entries.length]));
  return (
    <main>
      <Band>
        <div className="band-row">
          <div className="min-w-0">
            {/* A family name can be one long word: break it anywhere rather than run off a phone. */}
            <h1 className="wrap-anywhere">The {family.name} family</h1>
            <p className="band-sub">{lede}</p>
          </div>
        </div>
      </Band>
      <SnowSheet className="flex flex-col laptop:grid laptop:grid-cols-[minmax(0,1fr)_340px] laptop:items-start laptop:gap-10">
        {/* The rail comes first in reading order, as it does on a phone; on desktop it is the right
            column. Your own row leads the family members, as the one you open most. */}
        <div className="contents laptop:sticky laptop:top-6 laptop:col-start-2 laptop:row-start-1 laptop:grid laptop:gap-3">
          <ShoppingSummary shopping={shopping} className="order-1 mt-1 laptop:mt-0" />
          <MyRow me={home.me} />
          <Card className="order-5 mt-[30px] grid gap-3 p-4 laptop:mt-0">
            <div>
              <h2 className="font-display text-section">Someone missing?</h2>
              <p className="mt-1 text-aside wrap-anywhere text-ink-soft">
                Drop the invite link in the family chat. It only works for the {family.name} family.
              </p>
            </div>
            <Link href="/settings" className={buttonClasses("quiet")}>
              <Icon name="copy" size={18} />
              <span>Get invite link</span>
            </Link>
          </Card>
        </div>
        <div className="contents laptop:col-start-1 laptop:row-start-1 laptop:block">
          <section aria-labelledby="everyone-heading" className="order-3 mt-[30px] laptop:mt-0">
            <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-3">
              <SectionHeading id="everyone-heading" note={grownUps(adults.length + 1)}>
                Everyone
              </SectionHeading>
              {/* Kids don't sign in: the adult who adds a kid keeps their list (#6). */}
              <Link
                href={KIDS_PATH}
                className="-mr-1.5 inline-flex min-h-11 items-center gap-1 px-1.5 text-label font-semibold text-ink-soft no-underline hover:text-ink"
              >
                <span>{managesKids ? "Kids I manage" : "Add a kid"}</span>
                <Icon name={managesKids ? "forward" : "plus"} size={18} />
              </Link>
            </div>
            {adults.length > 0 ? (
              <ul aria-label="Family members: grown-ups" className={PEOPLE}>
                {adults.map((card) => (
                  <PersonRow
                    key={card.id}
                    card={card}
                    sub={openSummary(card)}
                    getting={gettingFor.get(card.id) ?? 0}
                  />
                ))}
              </ul>
            ) : (
              <p className="rounded-panel bg-surface px-[18px] py-4 text-ink-soft shadow-panel">
                Nobody else yet. Share the invite link and they&apos;ll show up here.
              </p>
            )}
          </section>
          {kids.length > 0 && (
            <section aria-labelledby="kids-heading" className="order-4 mt-[30px]">
              <SectionHeading id="kids-heading" note={kidsNote(kids, home.me.id)} className="mb-3">
                Kids
              </SectionHeading>
              <ul aria-label="Family members: kids" className={PEOPLE}>
                {kids.map((card) => (
                  <PersonRow
                    key={card.id}
                    card={card}
                    sub={
                      managesKid(card, home.me.id)
                        ? openSummary(card)
                        : `${managedBy(card.managers, home.me.id)} · ${openSummary(card)}`
                    }
                    getting={gettingFor.get(card.id) ?? 0}
                    kid
                  />
                ))}
              </ul>
            </section>
          )}
        </div>
      </SnowSheet>
    </main>
  );
}

const PEOPLE =
  "grid overflow-hidden rounded-panel bg-surface shadow-panel laptop:grid-cols-2 [&>li]:border-b [&>li]:border-line [&>li:last-child]:border-b-0 laptop:[&>li:nth-child(odd)]:border-r laptop:[&>li:nth-last-child(2):nth-child(odd)]:border-b-0";

function SectionHeading({
  id,
  note,
  className,
  children,
}: {
  id: string;
  note?: string;
  className?: string;
  children: string;
}) {
  return (
    <h2
      id={id}
      className={cx("flex flex-wrap items-baseline gap-x-2.5 font-display text-section", className)}
    >
      {children}
      {note && <small className="font-body text-aside font-medium text-ink-soft">{note}</small>}
    </h2>
  );
}

function managesKid(card: OtherMemberCard, me: MemberId) {
  return card.managers.some((m) => m.id === me);
}

function grownUps(n: number) {
  return n === 1 ? "1 grown-up" : `${n} grown-ups`;
}

function kidsNote(kids: OtherMemberCard[], me: MemberId): string {
  const mine = kids.filter((k) => managesKid(k, me)).map((k) => k.displayName);
  if (mine.length === 0) return kids.length === 1 ? "1 kid" : `${kids.length} kids`;
  return `you manage ${joinNames(mine)}'s ${mine.length === 1 ? "list" : "lists"}`;
}

/** "7 wishes · 3 still open", "6 wishes · all under wraps", "No wishes yet". Never for your own. */
function openSummary(card: OtherMemberCard): string {
  if (card.itemCount === 0) return wishCount(0);
  const open = card.stillOpen === 0 ? "all under wraps" : `${card.stillOpen} still open`;
  return `${wishCount(card.itemCount)} · ${open}`;
}

/** Someone else in the family: their bundle, name and open count, and what you're getting them. */
function PersonRow({
  card,
  sub,
  getting,
  kid = false,
}: {
  card: OtherMemberCard;
  sub: string;
  getting: number;
  kid?: boolean;
}) {
  return (
    <li>
      <Link
        href={memberPath(card.id)}
        data-member={kid ? "kid" : "adult"}
        className="group grid min-h-[76px] grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 py-2.5 pr-3 pl-2.5 text-ink no-underline laptop:py-3 laptop:pr-[18px] laptop:pl-3.5"
      >
        <PersonBundle memberId={card.id} size={56} className="row-span-2" />
        <b className="self-end text-[16px] font-semibold break-words group-hover:underline group-hover:underline-offset-3">
          {card.displayName}
        </b>
        <small className="col-start-2 self-start text-aside text-ink-soft">{sub}</small>
        <span className="col-start-3 row-span-2 row-start-1 flex items-center gap-1.5 text-ink-soft">
          {getting > 0 && (
            <span className="inline-flex items-center rounded-chip bg-primary px-2 py-1 text-meta font-semibold whitespace-nowrap text-on-primary">
              <span className="max-laptop:hidden">You&apos;re getting {getting}</span>
              <span className="laptop:hidden">Yours · {getting}</span>
            </span>
          )}
          <Icon name="forward" size={20} strokeWidth={1.7} />
        </span>
      </Link>
    </li>
  );
}

/** Your own row: your list and how many wishes are on it. Nothing about who is getting what. */
function MyRow({ me }: { me: MemberCard }) {
  return (
    <ul aria-label="Family members: you" className="order-2 mt-3 laptop:mt-0">
      <li
        data-member="me"
        className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-panel bg-surface py-2.5 pr-3 pl-2.5 shadow-panel"
      >
        <Link
          href={MY_LIST_PATH}
          className="group grid min-h-14 grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 text-ink no-underline"
        >
          <PersonBundle memberId={me.id} size={56} className="row-span-2" />
          <b className="self-end font-semibold group-hover:underline group-hover:underline-offset-3">
            My list
          </b>
          <small className="col-start-2 self-start text-aside break-words text-ink-soft">
            {wishCount(me.itemCount)} · {me.displayName}
          </small>
        </Link>
        <Link href={ADD_PATH} className={buttonClasses("quiet", "sm")}>
          <Icon name="plus" size={18} />
          <span>Add a wish</span>
        </Link>
      </li>
    </ul>
  );
}

/**
 * What you're getting, from your own shopping list: "You're getting 4 gifts for Ruth, Tom and
 * Daniel · 1 bought", with the way to it. Only ever your own gifts for other people.
 */
function ShoppingSummary({ shopping, className }: { shopping: ShoppingList; className?: string }) {
  const { people, totals } = shopping;
  // First names, as the family says them: "for Ruth, Tom and Daniel".
  const names = joinNames(people.map((p) => firstName(p.displayName)));
  const heading =
    totals.claimed > 0
      ? `You're getting ${plural(totals.claimed, "gift")}`
      : totals.group > 0
        ? `You're in on ${plural(totals.group, "group gift")}`
        : "Nothing to buy yet";
  const line =
    people.length === 0
      ? "Open someone's list and pick a gift. It shows up here."
      : totals.claimed > 0
        ? `for ${names}${totals.bought > 0 ? ` · ${totals.bought} bought` : ""}`
        : `for ${names}`;
  return (
    <Card
      className={cx("grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3.5 p-4", className)}
    >
      {people.length > 0 && (
        <span aria-hidden="true" className="relative row-span-2 h-[62px] w-[74px]">
          {people.slice(0, 3).map((p, i) => (
            <PersonBundle
              key={p.id}
              memberId={p.id}
              size={44}
              className={cx(
                "absolute",
                i === 0 && "bottom-0 left-0",
                i === 1 && "bottom-0 left-[30px]",
                i === 2 && "bottom-5 left-[15px]",
              )}
            />
          ))}
        </span>
      )}
      <h2
        className={cx(
          "font-display text-[19px] leading-[1.2] font-bold",
          people.length === 0 && "col-span-2",
        )}
      >
        {heading}
      </h2>
      <p
        className={cx(
          "text-[14.5px] break-words text-ink-soft",
          people.length === 0 && "col-span-2",
        )}
      >
        {line}
      </p>
      {/* The page's one primary action, once there is something on the list. */}
      <Link
        href={SHOPPING_PATH}
        className={cx(
          buttonClasses(people.length > 0 ? "primary" : "quiet"),
          "col-span-2 mt-3 w-full",
        )}
      >
        <Icon name="bag" size={19} strokeWidth={1.7} />
        <span>My shopping list</span>
      </Link>
    </Card>
  );
}

/** "Ruth Castellano" -> "Ruth", "Grandma Ruth" -> "Ruth". */
function firstName(name: string) {
  return shortName(name).split(/s+/)[0] || name;
}

function plural(n: number, one: string) {
  return `${n} ${n === 1 ? one : `${one}s`}`;
}
