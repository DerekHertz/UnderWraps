"use client";

import { EntryTitle } from "@/app/shopping/EntryTitle";
import { SHOPPING_SHEET } from "@/app/shopping/ShoppingBand";
import { BundleThumb } from "@/ui/bundle/BundleThumb";
import type { WrapForm } from "@/ui/bundle/wrap";
import { Button } from "@/ui/Button";
import { Card } from "@/ui/Card";
import { joinNames } from "@/ui/claim";
import { PersonBundle } from "@/ui/cloth/PersonBundle";
import { cx } from "@/ui/cx";
import { EmptyState } from "@/ui/EmptyState";
import { formatPrice, shortName } from "@/ui/gift";
import { Icon } from "@/ui/icons";
import { ClothStrip } from "@/ui/shell/Band";
import { StateChip } from "@/ui/StateChip";
import { PEOPLE, type RecipientId } from "./family";
import type {
  DemoShoppingEntry,
  DemoShoppingPerson,
  DemoShoppingTotals,
  shoppingList,
} from "./state";

/**
 * Pip's shopping list, laid out as /shopping is (src/app/shopping/page.tsx), from the demo's state.
 * The Bought switch and the "List" links act on the demo instead of the server.
 */
export function DemoShopping({
  list: { people, totals },
  onBought,
  onOpenList,
}: {
  list: ReturnType<typeof shoppingList>;
  onBought: (wishId: string, bought: boolean) => void;
  onOpenList: (person: RecipientId) => void;
}) {
  if (people.length === 0) {
    return (
      <EmptyState title="Nothing to buy yet" cloth="lattice">
        Open someone&apos;s list and pick a gift. Everything Pip is getting shows up here.
      </EmptyState>
    );
  }
  return (
    <div className={SHOPPING_SHEET}>
      <div className="laptop:sticky laptop:top-6 laptop:col-start-2 laptop:row-start-1">
        <Totals totals={totals} />
      </div>
      <div className="grid gap-[30px] laptop:col-start-1 laptop:row-start-1">
        {people.map((person) => (
          <Person key={person.person} person={person} onBought={onBought} onOpenList={onOpenList} />
        ))}
      </div>
    </div>
  );
}

function plural(n: number, one: string, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`;
}

function Totals({ totals }: { totals: DemoShoppingTotals }) {
  const { claimed, recipients, bought, group } = totals;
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
        {group > 0 && (
          <p className="text-aside text-ink-soft">
            Group gifts are settled outside the app, so they aren&apos;t counted in spent.
          </p>
        )}
      </section>
    </Card>
  );
}

function Person({
  person,
  onBought,
  onOpenList,
}: {
  person: DemoShoppingPerson;
  onBought: (wishId: string, bought: boolean) => void;
  onOpenList: (person: RecipientId) => void;
}) {
  const who = PEOPLE[person.person];
  const headingId = `demo-for-${who.id}`;
  return (
    <section aria-labelledby={headingId} className="rounded-panel bg-surface shadow-panel">
      <ClothStrip
        cloth={who.cloth}
        className="flex items-center gap-3 rounded-t-panel py-2.5 pr-2.5 pl-3 laptop:pr-4 laptop:pl-3.5"
      >
        <span className="grid size-12 shrink-0 place-items-center rounded-full bg-snow shadow-float">
          <PersonBundle cloth={who.cloth} size={38} />
        </span>
        <h2 id={headingId} className="min-w-0 flex-1 font-display text-section break-words">
          For {who.name}
        </h2>
        <button
          type="button"
          onClick={() => onOpenList(person.person)}
          aria-label={`${who.name}'s list`}
          className="inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-0.5 rounded-control border-0 bg-transparent px-1.5 text-label font-semibold text-white hover:underline"
        >
          <span>List</span>
          <Icon name="forward" size={18} />
        </button>
      </ClothStrip>
      <ul
        aria-label={`Gifts for ${who.name}`}
        className="grid [&>li+li]:border-t [&>li+li]:border-line"
      >
        {person.entries.map((entry) => (
          <Entry key={entry.wish.id} entry={entry} onBought={onBought} />
        ))}
      </ul>
    </section>
  );
}

function formOf(entry: DemoShoppingEntry): WrapForm {
  if (entry.bought) return "bought";
  return entry.group ? "chip-in" : "claimed";
}

function Entry({
  entry,
  onBought,
}: {
  entry: DemoShoppingEntry;
  onBought: (wishId: string, bought: boolean) => void;
}) {
  const organizes = entry.role !== "contributor";
  const { wish } = entry;
  const price = entry.group
    ? "Group"
    : wish.priceCents === null
      ? "No price"
      : formatPrice(wish.priceCents);
  return (
    <li className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3.5 px-3.5 pt-2.5 pb-3.5 laptop:gap-x-[18px] laptop:px-[18px]">
      <BundleThumb
        imageUrl={null}
        form={formOf(entry)}
        cloth={PEOPLE[entry.claimer].cloth}
        className="mt-1"
      />
      <div className="grid min-w-0 content-start gap-1">
        <div className="flex items-start justify-between gap-3">
          <EntryTitle title={wish.title} url={null} />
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
            <Button
              size="sm"
              variant="quiet"
              className={cx(entry.bought && "border-primary! bg-primary! text-on-primary!")}
              aria-pressed={entry.bought}
              onClick={() => onBought(wish.id, !entry.bought)}
            >
              <Icon name={entry.bought ? "check" : "circle"} />
              <span>Bought</span>
            </Button>
          </div>
        )}
      </div>
    </li>
  );
}

function groupWords({ role, group }: DemoShoppingEntry): string {
  if (!group) return "";
  const others = joinNames(group.others.map(shortName));
  const closed = group.open ? "" : " · closed";
  if (role === "organizer") {
    return `Group gift you organize${closed} · ${others ? `with ${others}` : "nobody else in yet"}`;
  }
  const organizer = shortName(group.organizerName);
  return `Group gift · ${organizer} organizes${closed} · you're in${others ? ` with ${others}` : ""}`;
}
