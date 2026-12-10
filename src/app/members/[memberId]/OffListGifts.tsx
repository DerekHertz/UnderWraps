"use client";

import { useId } from "react";
import { firstName } from "@/lists/labels";
import type { OffListGift } from "@/lists/listView";
import { useOffListSheet, type OffListRecipient } from "@/off-list/OffListSheet";
import { EntryTitle } from "@/app/shopping/EntryTitle";
import { Button } from "@/ui/Button";
import { shortName } from "@/ui/gift";
import { Icon } from "@/ui/icons";

/**
 * "Also bought, not on the list" (DER-90): gifts someone in the family already got the list's
 * owner that aren't wishes, so nobody buys a second one. Only ever on a giver's view of someone
 * else's list; the owner's own pages never render it, and their data never carries these gifts.
 * Only the giver can edit or remove theirs.
 */
export function OffListGifts({
  recipient,
  gifts,
}: {
  recipient: OffListRecipient;
  gifts: OffListGift[];
}) {
  const headingId = useId();
  const { open, sheet } = useOffListSheet(recipient);
  const first = firstName(recipient.displayName);

  return (
    <section aria-labelledby={headingId} data-off-list className="mt-[30px] grid gap-3">
      <h2 id={headingId} className="font-display text-section">
        Also bought, not on the list
      </h2>
      <p className="text-aside text-ink-soft">
        Gifts for {first} that aren’t wishes. {first} can’t see these.
      </p>
      {gifts.length > 0 && (
        <ul
          aria-label={`Also bought for ${recipient.displayName}`}
          className="grid rounded-panel bg-surface shadow-panel [&>li+li]:border-t [&>li+li]:border-line"
        >
          {gifts.map((gift) => (
            <li
              key={gift.id}
              data-off-list-gift
              className="grid gap-1 px-3.5 pt-1.5 pb-3.5 laptop:px-[18px]"
            >
              <div className="flex items-start justify-between gap-3">
                <EntryTitle title={gift.title} url={gift.url} />
                {gift.byMe && (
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
                )}
              </div>
              <p className="text-aside text-ink-soft">
                {gift.byMe ? "Bought by you" : `${shortName(gift.giverName)} bought it`}
              </p>
              {gift.note && <p className="text-aside wrap-anywhere">{gift.note}</p>}
            </li>
          ))}
        </ul>
      )}
      <div>
        <Button variant="quiet" onClick={(event) => open("new", event.currentTarget)}>
          <Icon name="plus" />
          <span className="whitespace-normal">I bought something that isn’t on the list</span>
        </Button>
      </div>
      {sheet}
    </section>
  );
}
