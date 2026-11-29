"use client";

import Link from "next/link";
import {
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useFormStatus } from "react-dom";
import { kidImportPath, MY_LIST_IMPORT_PATH } from "@/drafts/paths";
import { removeItem } from "@/items/actions";
import type { EditorItem } from "@/items/store";
import { KIDS_PATH } from "@/kids/paths";
import type { Kid } from "@/kids/store";
import type { SharedLink } from "@/links/extract";
import { MY_LIST_PATH } from "@/lists/paths";
import { OwnerBundle } from "@/ui/bundle/OwnerBundle";
import { Pile } from "@/ui/bundle/Pile";
import { Button, buttonClasses } from "@/ui/Button";
import type { Cloth } from "@/ui/cloth/cloth";
import { EmptyState } from "@/ui/EmptyState";
import { Icon } from "@/ui/icons";
import { Band, SnowSheet } from "@/ui/shell/Band";
import { OPEN_AFTER_MS, prefersReducedMotion } from "@/ui/motion";
import { Sheet } from "@/ui/Sheet";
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
 * A list as its owner sees it (mockups/under-wraps-r2/owner.html): the signed-in member's own (`kid`
 * absent), or a kid's they manage. Every wish is an open bundle in the list's own cloth, built from
 * the owner's fields alone, so nothing on the page can hint at a claim. A tap unties a wish and opens
 * it to edit or remove; Add a wish opens a new one. `share` (your own list only) opens the new-wish
 * sheet with a shared link in it, looked up straight away.
 */
export function MyListEditor({
  items,
  cloth,
  kid,
  draftsWaiting = 0,
  share,
}: {
  items: EditorItem[];
  /** The list owner's cloth: the band's and every bundle's. */
  cloth: Cloth;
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

  // The wish whose untie is playing; its editor opens when the untie finishes (OPEN_AFTER_MS). Any
  // sheet shown in the meantime cancels it, so a late untie can never replace a newer sheet, and a
  // second wish tapped mid-untie replaces the first (the last tap wins).
  const [untying, setUntying] = useState<EditorItem | null>(null);
  const untied = useEffectEvent((item: EditorItem) => show({ kind: "edit", item }));
  useEffect(() => {
    if (!untying) return;
    const timer = window.setTimeout(() => untied(untying), OPEN_AFTER_MS);
    // Following a link in this tab (Add from links, the header) gives the untie up, so it can't
    // open the editor while the next page loads. A link opened elsewhere (a modified or non-primary
    // click, a target other than _self, a download) leaves this page here, so the untie plays on.
    const leave = (event: MouseEvent) => {
      const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (!link || event.button !== 0) return;
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      const target = link.getAttribute("target");
      if ((target && target !== "_self") || link.hasAttribute("download")) return;
      setUntying(null);
    };
    document.addEventListener("click", leave, true);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("click", leave, true);
    };
  }, [untying]);
  // Navigating away hides this page in React's <Activity> with its state, and the effect above
  // would start the untie again on Back. Give it up when the page is hidden instead (Next's
  // "Preserving UI state" guide).
  useLayoutEffect(() => () => setUntying(null), []);

  function untie(item: EditorItem) {
    if (open) return;
    if (prefersReducedMotion()) show({ kind: "edit", item });
    else setUntying(item);
  }

  function show(next: Content) {
    setUntying(null);
    opener.current = document.activeElement as HTMLElement | null;
    const id = ++shown.current;
    showing.current = id;
    setOpen({ ...next, id });
  }

  /** Shows `next` in the open sheet in place of what's there; focus still goes back to its opener. */
  function replace(next: Content) {
    const id = ++shown.current;
    showing.current = id;
    setOpen({ ...next, id });
  }

  /** Closes showing `id` only if it is still the one on screen; a later sheet stays open. */
  function close(id: number) {
    if (showing.current !== id) return;
    showing.current = null;
    setOpen(null);
    // Back to the bundle or button that opened the sheet; after a remove that wish is gone, so Add.
    const back = opener.current?.isConnected ? opener.current : addButton.current;
    requestAnimationFrame(() => back?.focus());
  }

  const count = items.length === 1 ? "1 wish" : `${items.length} wishes`;
  const editing = open?.kind === "edit" ? open.item.id : null;
  return (
    <>
      <Band cloth={cloth} back={kid ? { href: KIDS_PATH, label: "Kids" } : undefined}>
        <div className="band-row">
          <div className="min-w-0">
            <h1 className="wrap-anywhere">{words.heading}</h1>
            <p className="band-sub">
              {items.length > 0 ? `${count}, ${words.cloth}` : "Nothing here yet."}
            </p>
          </div>
          {items.length > 0 && (
            <button
              ref={addButton}
              type="button"
              data-testid="add-wish"
              className={buttonClasses("on-cloth")}
              onClick={() => show({ kind: "add" })}
            >
              <Icon name="plus" />
              <span>Add a wish</span>
            </button>
          )}
        </div>
      </Band>
      <SnowSheet>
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
          <>
            <div className="pile-toolbar">
              <p className="secret">
                <Icon name="lock" size={17} strokeWidth={1.7} />
                {words.lead}
              </p>
              <Link
                href={importHref}
                data-testid="import-wishes"
                className={buttonClasses("quiet", "sm")}
              >
                <Icon name="link" />
                <span>Add from links</span>
              </Link>
            </div>
            <Pile
              label={words.listLabel}
              cloth={cloth}
              after={
                <button type="button" className="addtile" onClick={() => show({ kind: "add" })}>
                  <span className="win">
                    <Icon name="plus" size={30} />
                    <b>Add a wish</b>
                    <small>Paste a link and we fill in the rest</small>
                  </span>
                </button>
              }
            >
              {items.map((item) => (
                <OwnerBundle
                  key={item.id}
                  wish={{
                    id: item.id,
                    title: item.title,
                    priceCents: item.priceCents,
                    imageUrl: item.imageUrl,
                    priority: item.priority,
                  }}
                  cloth={cloth}
                  state={
                    untying?.id === item.id ? "untying" : editing === item.id ? "untied" : "tied"
                  }
                  onOpen={() => untie(item)}
                />
              ))}
            </Pile>
          </>
        )}
      </SnowSheet>

      <Sheet
        open={open !== null}
        onClose={() => open && close(open.id)}
        labelledBy={sheetTitle}
        variant="panel"
        className="sheet-wish"
      >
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
            cloth={cloth}
            titleId={sheetTitle}
            onDone={() => close(open.id)}
            onRemove={
              open.kind === "edit" ? () => replace({ kind: "remove", item: open.item }) : undefined
            }
          />
        ) : null}
      </Sheet>
    </>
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
