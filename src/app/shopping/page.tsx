import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { getMyShoppingList } from "@/claims/queries";
import type { ShoppingEntry, ShoppingPerson, ShoppingTotals } from "@/claims/totals";
import { memberPath } from "@/lists/paths";
import { BundleThumb } from "@/ui/bundle/BundleThumb";
import type { WrapForm } from "@/ui/bundle/wrap";
import { Card } from "@/ui/Card";
import { joinNames } from "@/ui/claim";
import { clothFor } from "@/ui/cloth/cloth";
import { PersonBundle } from "@/ui/cloth/PersonBundle";
import { EmptyState } from "@/ui/EmptyState";
import { formatPrice, shortName } from "@/ui/gift";
import { Icon } from "@/ui/icons";
import { Band, ClothStrip, SnowSheet } from "@/ui/shell/Band";
import { Skeleton } from "@/ui/Skeleton";
import { StateChip } from "@/ui/StateChip";
import { SignedInHeader } from "../SignedInHeader";
import { BoughtToggle } from "./BoughtToggle";

export const metadata: Metadata = { title: "My shopping list" };

/**
 * My shopping list (#52): every gift you're getting, grouped by who it's for under their cloth, each
 * gift a small bundle tied in its claimer's cloth as tightly as on their pile, with what's bought
 * and what you've spent. Only ever your own claims and the group gifts you're in, all on other
 * people's lists: nothing here is about your own wishes (see getShoppingList).
 */
export default function ShoppingPage() {
  return (
    <>
      <Suspense>
        <SignedInHeader current="shopping" />
      </Suspense>
      <main>
        <Band back={{ href: "/", label: "Family" }}>
          <div className="band-row">
            <div className="min-w-0">
              <h1>My shopping list</h1>
              <p className="band-sub">
                Everything you&apos;re getting, by who it&apos;s for. Only you see this list.
              </p>
            </div>
          </div>
        </Band>
        <SnowSheet className="grid gap-[30px] laptop:grid-cols-[minmax(0,1fr)_340px] laptop:items-start laptop:gap-10">
          <Suspense fallback={<Skeleton className="h-64 w-full rounded-panel laptop:col-span-2" />}>
            <Shopping />
          </Suspense>
        </SnowSheet>
      </main>
    </>
  );
}

async function Shopping() {
  const { people, totals } = await getMyShoppingList();
  if (people.length === 0) {
    return (
      <EmptyState title="Nothing to buy yet" cloth="lattice" className="laptop:col-span-2">
        Open someone&apos;s list and pick a gift. Everything you&apos;re getting shows up here.
      </EmptyState>
    );
  }
  return (
    <>
      {/* The totals come first, as on a phone; on desktop they're the sticky right rail. */}
      <div className="laptop:sticky laptop:top-6 laptop:col-start-2 laptop:row-start-1">
        <Totals totals={totals} />
      </div>
      <div className="grid gap-[30px] laptop:col-start-1 laptop:row-start-1">
        {people.map((person) => (
          <Person key={person.id} person={person} />
        ))}
      </div>
    </>
  );
}

function plural(n: number, one: string, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`;
}

/**
 * "You're getting 3 gifts · for 2 people · 1 bought · $34 spent", and what isn't counted: bought
 * gifts with no price, and group gifts, whose cost is settled outside the app.
 */
function Totals({ totals }: { totals: ShoppingTotals }) {
  const { claimed, recipients, bought, unpriced, group } = totals;
  const notes = [
    unpriced > 0 &&
      (unpriced === 1
        ? "1 bought gift has no price, so it isn't in spent."
        : `${unpriced} bought gifts have no price, so they aren't in spent.`),
    group > 0 &&
      claimed > 0 &&
      `Plus ${plural(group, "group gift")}, settled outside the app and not counted here.`,
    claimed === 0 && "Group gifts are settled outside the app, so nothing is counted here.",
  ].filter((note): note is string => typeof note === "string");
  return (
    <Card className="p-4 laptop:p-5">
      <section aria-label="Totals" className="grid gap-1.5">
        <h2 className="font-display text-section">
          {claimed > 0
            ? `You're getting ${plural(claimed, "gift")}`
            : `You're in on ${plural(group, "group gift")}`}
        </h2>
        {claimed > 0 && (
          <p className="text-label text-ink-soft">
            for {plural(recipients, "person", "people")} · {bought} bought ·{" "}
            <b className="font-semibold text-ink">{formatPrice(totals.spentCents)} spent</b>
          </p>
        )}
        {notes.map((note) => (
          <p key={note} className="text-aside text-ink-soft">
            {note}
          </p>
        ))}
      </section>
    </Card>
  );
}

/** One person's gifts: a panel headed by a strip of their cloth, a row per gift. */
function Person({ person }: { person: ShoppingPerson }) {
  const headingId = `for-${person.id}`;
  return (
    <section aria-labelledby={headingId} className="rounded-panel bg-surface shadow-panel">
      <ClothStrip
        cloth={clothFor(person.id)}
        className="flex items-center gap-3 rounded-t-panel py-2.5 pr-2.5 pl-3 laptop:pr-4 laptop:pl-3.5"
      >
        {/* On a snow disc, as in the brand bar, so their bundle stands off their own cloth. */}
        <span className="grid size-12 shrink-0 place-items-center rounded-full bg-snow shadow-float">
          <PersonBundle memberId={person.id} size={38} />
        </span>
        <h2 id={headingId} className="min-w-0 flex-1 font-display text-section break-words">
          For {person.displayName}
        </h2>
        <Link
          href={memberPath(person.id)}
          className="inline-flex min-h-11 shrink-0 items-center gap-0.5 rounded-control px-1.5 text-label font-semibold no-underline hover:underline"
        >
          <span>List</span>
          <Icon name="forward" size={18} />
        </Link>
      </ClothStrip>
      <ul
        aria-label={`Gifts for ${person.displayName}`}
        className="grid [&>li+li]:border-t [&>li+li]:border-line"
      >
        {person.entries.map((entry) => (
          <Entry key={entry.itemId} entry={entry} />
        ))}
      </ul>
    </section>
  );
}

/** How the gift sits on its owner's pile for you: chip-in for a group gift, then claimed, bought. */
function formOf(entry: ShoppingEntry): WrapForm {
  if (entry.bought) return "bought";
  return entry.group ? "chip-in" : "claimed";
}

/**
 * One gift: its bundle, its name (linking to the shop), its price ("Group" for a group gift), the
 * group, and the bought switch for the organizer; a contributor sees a Bought chip instead.
 */
function Entry({ entry }: { entry: ShoppingEntry }) {
  const organizes = entry.role !== "contributor";
  const price = entry.group
    ? "Group"
    : entry.priceCents === null
      ? "No price"
      : formatPrice(entry.priceCents);
  return (
    <li className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3.5 px-3.5 pt-2.5 pb-3.5 laptop:gap-x-[18px] laptop:px-[18px]">
      <BundleThumb
        imageUrl={entry.imageUrl}
        form={formOf(entry)}
        cloth={clothFor(entry.claimerId)}
        className="mt-1"
      />
      <div className="grid min-w-0 content-start gap-1">
        <div className="flex items-start justify-between gap-3">
          {/* Shrinks to the room the price leaves and breaks a long word; a short name is still a
              44px target. */}
          <a
            href={entry.url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 min-w-11 items-center font-semibold wrap-anywhere text-ink underline-offset-3 hover:underline"
          >
            {entry.title}
          </a>
          <span className="num inline-flex min-h-11 shrink-0 items-center font-display text-[18px] font-bold text-ink">
            {price}
          </span>
        </div>
        {(entry.group || (!organizes && entry.bought)) && (
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-aside text-ink-soft">
            {!organizes && entry.bought && (
              <StateChip mine bought>
                Bought
              </StateChip>
            )}
            {entry.group && <span>{groupWords(entry)}</span>}
          </p>
        )}
        {organizes && (
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
            <BoughtToggle itemId={entry.itemId} claimId={entry.claimId} bought={entry.bought} />
          </div>
        )}
      </div>
    </li>
  );
}

/**
 * "Group gift you organize · with Ben and Cal", "Group gift · Ann organizes · you're in with Cal".
 * A closed one says so: nobody new can chip in.
 */
function groupWords({ role, group }: ShoppingEntry): string {
  if (!group) return "";
  const others = joinNames(group.others.map(shortName));
  const closed = group.open ? "" : " · closed";
  if (role === "organizer") {
    return `Group gift you organize${closed} · ${others ? `with ${others}` : "nobody else in yet"}`;
  }
  const organizer = shortName(group.organizerName);
  return `Group gift · ${organizer} organizes${closed} · you're in${others ? ` with ${others}` : ""}`;
}
