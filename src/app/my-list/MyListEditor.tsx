"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { kidImportPath, MY_LIST_IMPORT_PATH } from "@/drafts/paths";
import { removeItem } from "@/items/actions";
import type { EditorItem } from "@/items/store";
import type { Kid } from "@/kids/store";
import type { SharedLink } from "@/links/extract";
import { MY_LIST_PATH } from "@/lists/paths";
import { Button, buttonClasses } from "@/ui/Button";
import { Card } from "@/ui/Card";
import { cx } from "@/ui/cx";
import { EmptyState } from "@/ui/EmptyState";
import { clothFor, formatPrice } from "@/ui/gift";
import { Icon } from "@/ui/icons";
import { ProductImage } from "@/ui/ProductImage";
import { Sheet } from "@/ui/Sheet";
import { PriorityTag } from "@/ui/Tag";
import { ItemForm } from "./ItemForm";
import { listWords, type ListWords } from "./listWords";

type Content =
  | { kind: "add"; startLink?: string; notice?: string }
  | { kind: "edit"; item: EditorItem }
  | { kind: "remove"; item: EditorItem };
/** One showing of the sheet. A new showing gets a new id, even for the same item. */
type Open = Content & { id: number };

/** A link someone shared to `/add` (#59), as the new-wish sheet it opens with. */
function sharedAdd(share: SharedLink): Content {
  if (share.kind === "link") return { kind: "add", startLink: share.url };
  if (share.kind === "invalid") {
    return {
      kind: "add",
      notice: "That share didn't include a web link we can use, so fill this in yourself.",
    };
  }
  return { kind: "add" };
}

/**
 * A list's wishes as plain cards (never wrapped), with add, edit and remove-with-confirm: the
 * signed-in member's own (`kid` absent), or a kid's they manage. `share` (your own list only)
 * opens the new-wish sheet with a shared link in it, looked up straight away.
 */
export function MyListEditor({
  items,
  kid,
  draftsWaiting = 0,
  share,
}: {
  items: EditorItem[];
  kid?: Kid;
  /** Imported wishes waiting for review on this list (#59). */
  draftsWaiting?: number;
  share?: SharedLink;
}) {
  const words = listWords(kid);
  const importHref = kid ? kidImportPath(kid.id) : MY_LIST_IMPORT_PATH;
  const [open, setOpen] = useState<Open | null>(() =>
    share ? { ...sharedAdd(share), id: 1 } : null,
  );
  // The showing on screen now, read by saves and removes that finish after the user moved on.
  const showing = useRef<number | null>(share ? 1 : null);
  const shown = useRef(share ? 1 : 0);

  // A share arrives at /add?url=...; once its sheet is open the address is plain My list again, so
  // a reload or Back doesn't open it a second time.
  useEffect(() => {
    if (share) window.history.replaceState(null, "", MY_LIST_PATH);
  }, [share]);
  const opener = useRef<HTMLElement | null>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const sheetTitle = useId();

  function show(next: Content) {
    opener.current = document.activeElement as HTMLElement | null;
    const id = ++shown.current;
    showing.current = id;
    setOpen({ ...next, id });
  }

  /** Closes showing `id` only if it is still the one on screen; a later sheet stays open. */
  function close(id: number) {
    if (showing.current !== id) return;
    showing.current = null;
    setOpen(null);
    // Back to the button that opened the sheet; after a remove that card is gone, so Add.
    const back = opener.current?.isConnected ? opener.current : addButton.current;
    requestAnimationFrame(() => back?.focus());
  }

  const count = items.length === 1 ? "1 wish." : `${items.length} wishes.`;
  return (
    <>
      <section className="mt-2 mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div>
          <h1 className="break-words">{words.heading}</h1>
          <p className="mt-1 max-w-[46ch] text-lead text-ink-soft">
            {items.length > 0 && `${count} `}
            {words.lead}
          </p>
        </div>
        {items.length > 0 && (
          <div className="flex w-full flex-col gap-2.5 sm:w-auto sm:flex-row">
            <Link
              href={importHref}
              data-testid="import-wishes"
              className={cx(buttonClasses("quiet"), "w-full sm:w-auto")}
            >
              <Icon name="link" />
              <span>Add from links</span>
            </Link>
            <button
              ref={addButton}
              type="button"
              data-testid="add-wish"
              className={cx(buttonClasses("primary"), "w-full sm:w-auto")}
              onClick={() => show({ kind: "add" })}
            >
              <Icon name="plus" />
              <span>Add a wish</span>
            </button>
          </div>
        )}
      </section>

      {draftsWaiting > 0 && (
        <p className="mb-6 rounded-control bg-berry-wash px-4 py-3 text-berry">
          {draftsWaiting === 1 ? "1 imported wish is" : `${draftsWaiting} imported wishes are`}{" "}
          waiting for you to check.{" "}
          <Link
            href={importHref}
            className="inline-flex min-h-11 items-center align-middle font-bold text-berry"
          >
            Review {draftsWaiting === 1 ? "it" : "them"}
          </Link>
        </p>
      )}

      {items.length === 0 ? (
        <EmptyState
          title={words.emptyTitle}
          cloth="lattice"
          action={
            <div className="flex flex-col items-center gap-2.5">
              <button
                ref={addButton}
                type="button"
                data-testid="add-wish"
                className={buttonClasses("primary")}
                onClick={() => show({ kind: "add" })}
              >
                <Icon name="plus" />
                <span>Add a first wish</span>
              </button>
              <Link
                href={importHref}
                data-testid="import-wishes"
                className={buttonClasses("quiet")}
              >
                <Icon name="link" />
                <span>Add many from links</span>
              </Link>
            </div>
          }
        >
          {words.emptyBody}
        </EmptyState>
      ) : (
        <ul
          aria-label={words.listLabel}
          className="grid gap-3 laptop:grid-cols-2 laptop:gap-x-[22px] laptop:gap-y-[18px]"
        >
          {items.map((item) => (
            <li key={item.id}>
              <WishCard
                item={item}
                onEdit={() => show({ kind: "edit", item })}
                onRemove={() => show({ kind: "remove", item })}
              />
            </li>
          ))}
        </ul>
      )}

      <Sheet open={open !== null} onClose={() => open && close(open.id)} labelledBy={sheetTitle}>
        {open?.kind === "remove" ? (
          <RemoveConfirm
            key={open.id}
            item={open.item}
            words={words}
            titleId={sheetTitle}
            onDone={() => close(open.id)}
          />
        ) : open ? (
          <ItemForm
            key={open.id}
            item={open.kind === "edit" ? open.item : null}
            startLink={open.kind === "add" ? open.startLink : undefined}
            notice={open.kind === "add" ? open.notice : undefined}
            kid={kid}
            words={words}
            titleId={sheetTitle}
            onDone={() => close(open.id)}
          />
        ) : null}
      </Sheet>
    </>
  );
}

/** "rei.com" from "https://www.rei.com/product/1". */
function storeOf(url: string): string {
  return new URL(url).hostname.replace(/^www\./, "");
}

function WishCard({
  item,
  onEdit,
  onRemove,
}: {
  item: EditorItem;
  onEdit: () => void;
  onRemove: () => void;
}) {
  return (
    <Card cloth={clothFor(item.id)} className="h-full">
      <div className="flex gap-3 pt-3.5 pr-4 pb-1 pl-4">
        <ProductImage
          src={item.imageUrl}
          className="size-16 flex-none rounded-control border-[1.5px] border-line"
        />
        <div className="min-w-0 flex-1">
          {item.priority && <PriorityTag className="mb-1.5" />}
          <h2 className="text-lead leading-[1.3] font-bold break-words">{item.title}</h2>
          <a
            href={item.url}
            target="_blank"
            rel="noopener noreferrer"
            className="text-aside text-ink-soft underline-offset-2"
          >
            {storeOf(item.url)}
          </a>
          {item.note && (
            <p className="mt-1 text-label break-words text-ink-soft italic">{item.note}</p>
          )}
        </div>
        {item.priceCents !== null && (
          <p className="font-display text-section">{formatPrice(item.priceCents)}</p>
        )}
      </div>
      <div className="flex gap-1 px-2 pb-1.5">
        <Button variant="plain" size="sm" onClick={onEdit} aria-label={`Edit ${item.title}`}>
          <Icon name="edit" />
          <span>Edit</span>
        </Button>
        <Button variant="plain" size="sm" onClick={onRemove} aria-label={`Remove ${item.title}`}>
          <Icon name="trash" />
          <span>Remove</span>
        </Button>
      </div>
    </Card>
  );
}

function RemoveConfirm({
  item,
  words,
  titleId,
  onDone,
}: {
  item: EditorItem;
  words: ListWords;
  titleId: string;
  onDone: () => void;
}) {
  return (
    <form
      action={async (formData) => {
        await removeItem(formData);
        onDone();
      }}
      className="grid gap-4 px-6 pt-6 pb-7"
    >
      <input type="hidden" name="itemId" value={item.id} />
      <h2 id={titleId} className="font-display text-[28px] leading-[1.1]">
        Remove this wish?
      </h2>
      <p className="text-ink-soft">
        <b className="text-ink">{item.title}</b> comes off {words.whose} list for everyone.
      </p>
      <div className="flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
        <Button variant="plain" onClick={onDone} data-autofocus>
          Keep it
        </Button>
        <SubmitButton>
          <Icon name="trash" />
          <span>Remove</span>
        </SubmitButton>
      </div>
    </form>
  );
}

function SubmitButton({ children }: { children: ReactNode }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className={buttonClasses("primary")}>
      {children}
    </button>
  );
}
