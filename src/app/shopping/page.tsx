import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { getMyShoppingList } from "@/claims/queries";
import type { ShoppingEntry, ShoppingPerson, ShoppingTotals } from "@/claims/totals";
import { APP_NAME } from "@/config/app";
import type { MemberId } from "@/db/ids";
import { memberPath } from "@/lists/paths";
import { Card } from "@/ui/Card";
import { joinNames } from "@/ui/claim";
import { EmptyState } from "@/ui/EmptyState";
import { formatPrice, shortName } from "@/ui/gift";
import { Icon } from "@/ui/icons";
import { MiniBundle } from "@/ui/MiniBundle";
import { Skeleton } from "@/ui/Skeleton";
import { mainNav } from "../nav";
import { SignedInHeader } from "../SignedInHeader";
import { BoughtToggle } from "./BoughtToggle";

export const metadata: Metadata = { title: `My shopping list · ${APP_NAME}` };

/**
 * My shopping list (#52): every gift you're getting, grouped by who it's for, with what's bought and
 * what you've spent. Reached from the family home, the account page and a claimed gift's detail; the
 * phone header has no room for a sixth item.
 */
export default function ShoppingPage() {
  return (
    <>
      <Suspense fallback={<div className="h-[60px] laptop:h-[72px]" />}>
        <SignedInHeader nav={mainNav()} />
      </Suspense>
      <main className="mx-auto grid w-full max-w-[760px] content-start gap-4 px-4 pt-2 pb-16 laptop:pt-6 laptop:pb-24">
        <Link
          href="/"
          className="-ml-1.5 inline-flex min-h-11 items-center gap-1 justify-self-start font-bold text-ink-2 no-underline"
        >
          <Icon name="back" />
          <span>Family</span>
        </Link>
        <h1>My shopping list</h1>
        <Suspense fallback={<Skeleton className="h-64 w-full rounded-lg" />}>
          <Shopping />
        </Suspense>
      </main>
    </>
  );
}

async function Shopping() {
  const { people, totals } = await getMyShoppingList();
  if (people.length === 0) {
    return (
      <EmptyState title="Nothing to buy yet" cloth="lattice">
        Open someone&apos;s list and pick a gift. Everything you&apos;re getting shows up here.
      </EmptyState>
    );
  }
  return (
    <>
      <Totals totals={totals} people={people.length} />
      {people.map((person) => (
        <Person key={person.id} person={person} />
      ))}
    </>
  );
}

function plural(n: number, one: string, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`;
}

/** "You're getting 3 gifts · for 2 people · 1 bought · $34 spent", and what isn't counted. */
function Totals({ totals, people }: { totals: ShoppingTotals; people: number }) {
  const notes = [
    totals.unpriced > 0 &&
      `${plural(totals.unpriced, "bought gift")} ${totals.unpriced === 1 ? "has" : "have"} no price, so ${totals.unpriced === 1 ? "it isn't" : "they aren't"} in spent.`,
    totals.group > 0 &&
      `Plus ${plural(totals.group, "group gift")}, shared outside the app and not counted here.`,
  ].filter(Boolean);
  return (
    <Card className="grid gap-1 p-[18px] laptop:p-6">
      <section aria-label="Totals">
        <h2 className="font-display text-section">
          You&apos;re getting {plural(totals.claimed, "gift")}
        </h2>
        <p className="text-label text-ink-2">
          for {plural(people, "person", "people")} · {totals.bought} bought ·{" "}
          <b className="text-ink">{formatPrice(totals.spentCents)} spent</b>
        </p>
        {notes.map((note) => (
          <p key={note as string} className="mt-1 text-label text-ink-2">
            {note}
          </p>
        ))}
      </section>
    </Card>
  );
}

function Person({ person }: { person: ShoppingPerson }) {
  const headingId = `for-${person.id}`;
  return (
    <section aria-labelledby={headingId} className="grid gap-2">
      <div className="mt-2 flex items-center gap-3">
        <MiniBundle personId={person.id} name={person.displayName} />
        <h2 id={headingId} className="min-w-0 flex-1 font-display text-section break-words">
          For {person.displayName}
        </h2>
        <Link
          href={memberPath(person.id as MemberId)}
          className="-mr-1.5 inline-flex min-h-11 shrink-0 items-center gap-1 font-bold text-ink-2 no-underline"
        >
          <span>List</span>
          <Icon name="forward" />
        </Link>
      </div>
      <ul aria-label={`Gifts for ${person.displayName}`} className="grid gap-2">
        {person.entries.map((entry) => (
          <Entry key={entry.itemId} entry={entry} />
        ))}
      </ul>
    </section>
  );
}

function Entry({ entry }: { entry: ShoppingEntry }) {
  const organizes = entry.role !== "contributor";
  return (
    <li>
      <Card className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-1 p-3.5 laptop:p-4">
        <a
          href={entry.url}
          target="_blank"
          rel="noopener noreferrer"
          className="min-h-11 font-bold break-words text-ink"
        >
          {entry.title}
        </a>
        <span className="font-display text-lead text-cobalt">
          {entry.group
            ? "Group"
            : entry.priceCents === null
              ? "No price"
              : formatPrice(entry.priceCents)}
        </span>
        <p className="col-span-2 flex flex-wrap items-center gap-1.5 text-label text-ink-2">
          {entry.bought && (
            <span className="inline-flex items-center gap-1 rounded-pill bg-me-bg py-[3px] pr-[9px] pl-1.5 text-meta font-bold text-me-ink">
              <Icon name="check" size={15} />
              Bought
            </span>
          )}
          {entry.group && <span>{groupWords(entry)}</span>}
        </p>
        {organizes && (
          <div className="col-span-2 flex flex-wrap items-center gap-2">
            <BoughtToggle itemId={entry.itemId} bought={entry.bought} />
          </div>
        )}
      </Card>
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
