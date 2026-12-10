"use client";

import { useOffListSheet, type OffListRecipient } from "@/off-list/OffListSheet";
import type { MyOffListGift } from "@/off-list/shopping";
import { BundleThumb } from "@/ui/bundle/BundleThumb";
import { Button } from "@/ui/Button";
import { clothFor } from "@/ui/cloth/cloth";
import { cx } from "@/ui/cx";
import { Icon } from "@/ui/icons";
import { StateChip } from "@/ui/StateChip";
import { EntryTitle } from "./EntryTitle";

/**
 * A person's gifts on the shopping list that the viewer bought off their list (DER-105), under the
 * wishes they claimed, each marked "Not on the list", and the button that records another. The same
 * sheet, rules and wording as the member page's "Also bought, not on the list": only the viewer's
 * own gifts reach here, so each can be edited or removed. `divided` rules it off from the claims
 * above it.
 */
export function NotOnTheList({
  recipient,
  gifts,
  divided,
}: {
  recipient: OffListRecipient;
  gifts: MyOffListGift[];
  divided: boolean;
}) {
  const { open, sheet } = useOffListSheet(recipient);
  return (
    <div data-off-list className={cx("grid", divided && "border-t border-line")}>
      {gifts.length > 0 && (
        <ul
          aria-label={`Not on the list, for ${recipient.displayName}`}
          className="grid border-b border-line [&>li+li]:border-t [&>li+li]:border-line"
        >
          {gifts.map((gift) => (
            <li
              key={gift.id}
              data-off-list-gift
              className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3.5 px-3.5 pt-2.5 pb-3.5 laptop:gap-x-[18px] laptop:px-[18px]"
            >
              <BundleThumb
                imageUrl={null}
                form="bought"
                cloth={clothFor(gift.giverId)}
                className="mt-1"
              />
              <div className="grid min-w-0 content-start gap-1">
                <div className="flex items-start justify-between gap-3">
                  <EntryTitle title={gift.title} url={gift.url} />
                  <Button
                    variant="plain"
                    size="sm"
                    className="-mr-2 shrink-0"
                    aria-label={`Edit ${gift.title}`}
                    onClick={(event) => open(gift, event.currentTarget)}
                  >
                    <Icon name="edit" />
                    <span>Edit</span>
                  </Button>
                </div>
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-aside text-ink-soft">
                  <StateChip>Not on the list</StateChip>
                  <span>Bought by you</span>
                </p>
                {gift.note && <p className="text-aside wrap-anywhere">{gift.note}</p>}
              </div>
            </li>
          ))}
        </ul>
      )}
      <div className="px-3.5 py-2.5 laptop:px-[18px]">
        <Button variant="quiet" size="sm" onClick={(event) => open("new", event.currentTarget)}>
          <Icon name="plus" />
          <span className="whitespace-normal">I bought something that isn’t on the list</span>
        </Button>
      </div>
      {sheet}
    </div>
  );
}
