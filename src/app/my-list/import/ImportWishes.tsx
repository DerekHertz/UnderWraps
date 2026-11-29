"use client";

import Link from "next/link";
import { startTransition, useEffect, useId, useRef, useState, type FormEvent } from "react";
import { approveAllDrafts, discardDraft, importLinks, lookUpDrafts } from "@/drafts/actions";
import type { ImportResult } from "@/drafts/store";
import { LOOKUP_CHUNK } from "@/drafts/limits";
import { SHARE_HELP_PATH } from "@/drafts/paths";
import type { Draft } from "@/drafts/store";
import type { DraftId } from "@/db/ids";
import type { ItemFormState } from "@/items/actions";
import { itemFormValues } from "@/items/input";
import type { Kid } from "@/kids/store";
import { extractLinks, IMPORT_MAX, PASTE_MAX, type ExtractedLinks } from "@/links/extract";
import { Button, buttonClasses } from "@/ui/Button";
import { Card } from "@/ui/Card";
import { FIELD, LABEL } from "@/ui/Field";
import { cx } from "@/ui/cx";
import { Icon } from "@/ui/icons";
import { ItemForm } from "../ItemForm";
import { listWords } from "../listWords";

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "3 repeats, 2 past the first 25 and 1 that isn't a web link", or "" when nothing was left out. */
function leftOut({ repeats, overLimit, unusable }: Omit<ExtractedLinks, "links">): string {
  const parts = [
    repeats > 0 && plural(repeats, "repeat"),
    overLimit > 0 && `${overLimit} past the first ${IMPORT_MAX}`,
    unusable > 0 && `${unusable} that ${unusable === 1 ? "isn't a web link" : "aren't web links"}`,
  ].filter(Boolean) as string[];
  if (parts.length === 0) return "";
  return parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
}

/** What the last import said, as the status line under the paste box. */
function importMessage(result: ImportResult, whose: string): string {
  switch (result.status) {
    case "empty":
      return "No web links in that text. Links start with https://";
    case "full":
      return result.room > 0
        ? `There's only room for ${plural(result.room, "more draft")}. Add or discard some below first.`
        : "There are already plenty of drafts waiting. Add or discard some below first.";
    case "limited":
      return (
        `You've looked up a lot of links in the last hour, so none of these were added. ` +
        (result.left > 0
          ? `Paste up to ${result.left} at a time, or try again in about ${plural(result.retryInMinutes, "minute")}.`
          : `Try again in about ${plural(result.retryInMinutes, "minute")}.`)
      );
    case "imported": {
      const already =
        result.already > 0
          ? ` ${plural(result.already, "link was", "links were")} already on ${whose} list or waiting below.`
          : "";
      const skipped = leftOut(result);
      const left = skipped ? ` Left out ${skipped}.` : "";
      if (result.added === 0) return `Nothing new to add.${already}${left}`;
      return `Added ${plural(result.added, "draft")}. Looking them up now.${already}${left}`;
    }
  }
}

/** "rei.com/product/123" from a link, for naming a draft before its lookup. */
function linkLabel(url: string): string {
  const { hostname, pathname } = new URL(url);
  const path = pathname === "/" ? "" : pathname;
  const label = hostname.replace(/^www\./, "") + path;
  return label.length > 60 ? `${label.slice(0, 57)}…` : label;
}

/** "everlane.com" from a link: where a draft came from. */
function shopOf(url: string): string {
  return new URL(url).hostname.replace(/^www\./, "");
}

/**
 * Bulk import (#59): paste links, and each becomes a draft wish, looked up a few at a time. Each
 * draft is the single-wish editor (name, price, picture, note, top wish) with Add and Discard;
 * nothing goes on the list until it is added. Drafts live on the server, so they wait across
 * reloads and visits until someone adds or discards them. The page's title and lead are in the
 * band above (ImportScreen).
 */
export function ImportWishes({
  drafts,
  kid,
  listHref,
}: {
  drafts: Draft[];
  kid?: Kid;
  listHref: string;
}) {
  const words = listWords(kid);
  const kidId = kid?.id;
  const [text, setText] = useState("");
  const found = extractLinks(text);
  const skipped = leftOut(found);
  const [importing, setImporting] = useState(false);
  const [message, setMessage] = useState("");
  const paste = useId();

  async function startImport(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setImporting(true);
    try {
      const result = await importLinks({ kidId, text });
      setMessage(importMessage(result, words.whose));
      if (result.status === "imported") setText("");
    } finally {
      setImporting(false);
    }
  }

  // Lookups: the drafts still waiting, LOOKUP_CHUNK per call, one call after another. A draft is
  // asked for once per visit; the server skips any another tab already took.
  const waiting = drafts.filter((d) => d.lookup === "pending").map((d) => d.id);
  const asked = useRef(new Set<DraftId>());
  const [lookingUp, setLookingUp] = useState<DraftId[]>([]);
  const [lookupFailed, setLookupFailed] = useState(false);
  const waitingKey = waiting.join(",");
  useEffect(() => {
    if (lookingUp.length > 0 || lookupFailed) return;
    const next = waitingKey
      .split(",")
      .filter((id): id is DraftId => id !== "" && !asked.current.has(id as DraftId))
      .slice(0, LOOKUP_CHUNK);
    if (next.length === 0) return;
    next.forEach((id) => asked.current.add(id));
    setLookingUp(next);
    startTransition(async () => {
      try {
        await lookUpDrafts({ kidId, ids: next });
      } catch {
        next.forEach((id) => asked.current.delete(id));
        setLookupFailed(true);
      } finally {
        setLookingUp([]);
      }
    });
  }, [waitingKey, lookingUp.length, lookupFailed, kidId]);

  // "Add all": what the reviewed drafts' forms say now. Drafts that come back invalid are drawn
  // again with their messages (a new key, so their form starts from that answer).
  const list = useRef<HTMLUListElement>(null);
  const [retries, setRetries] = useState<Record<string, ItemFormState & { attempt: number }>>({});
  const [addingAll, setAddingAll] = useState(false);
  const [doneMessage, setDoneMessage] = useState("");
  const reviewable = drafts.filter((d) => d.lookup !== "pending");

  function addAll() {
    const forms = list.current?.querySelectorAll<HTMLFormElement>("form[data-draft-id]") ?? [];
    const sent = Array.from(forms, (form) => ({
      draftId: form.dataset.draftId!,
      values: itemFormValues(new FormData(form)),
    }));
    if (sent.length === 0) return;
    setAddingAll(true);
    startTransition(async () => {
      try {
        const { approved, invalid } = await approveAllDrafts({ kidId, drafts: sent });
        setRetries((previous) => {
          const next = { ...previous };
          for (const [draftId, answer] of Object.entries(invalid)) {
            next[draftId] = {
              status: "invalid",
              ...answer,
              attempt: (previous[draftId]?.attempt ?? 0) + 1,
            };
          }
          return next;
        });
        const fix = Object.keys(invalid).length;
        setDoneMessage(
          `Added ${plural(approved, "wish", "wishes")} to ${words.whose} list.` +
            (fix > 0 ? ` ${plural(fix, "draft needs", "drafts need")} fixing first.` : ""),
        );
      } finally {
        setAddingAll(false);
      }
    });
  }

  function discard(draftId: DraftId) {
    startTransition(async () => {
      await discardDraft({ kidId, draftId });
    });
  }

  return (
    <>
      <Card className="grid max-w-[720px] gap-3 p-[18px] laptop:p-6">
        <form onSubmit={startImport} className="grid gap-3" aria-label="Paste links">
          <div className="grid gap-1.5">
            <label htmlFor={paste} className={LABEL}>
              Links
            </label>
            <textarea
              id={paste}
              value={text}
              onChange={(event) => setText(event.currentTarget.value)}
              rows={5}
              maxLength={PASTE_MAX}
              placeholder={"https://…\nhttps://…"}
              aria-describedby={`${paste}-count`}
              className={cx(FIELD, "resize-y leading-[1.45]")}
            />
            <p
              id={`${paste}-count`}
              className="text-caption text-ink-soft"
              data-testid="link-count"
            >
              {found.links.length === 0
                ? `Up to ${IMPORT_MAX} links at a time.`
                : `${plural(found.links.length, "link")} found.`}
              {skipped && ` Left out ${skipped}.`}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2.5">
            <button
              type="submit"
              disabled={importing || found.links.length === 0}
              className={cx(buttonClasses("primary"), "flex-[1_1_200px] sm:flex-none")}
            >
              <Icon name="link" />
              <span>Look them up</span>
            </button>
            <Link
              href={SHARE_HELP_PATH}
              className="inline-flex min-h-11 items-center text-caption font-semibold text-ink underline"
            >
              Send links from your phone&apos;s share button
            </Link>
          </div>
          <p
            role="status"
            data-testid="import-status"
            className="text-label font-semibold empty:hidden"
          >
            {message}
          </p>
        </form>
      </Card>

      {drafts.length > 0 ? (
        <section className="mt-[30px] laptop:mt-10" aria-labelledby="drafts-heading">
          <div className="mb-4 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
            <div>
              <h2
                id="drafts-heading"
                className="font-display text-section font-bold tracking-[-0.005em]"
              >
                Waiting for you ({drafts.length})
              </h2>
              <p className="mt-1 text-aside text-ink-soft">
                Nothing goes on {words.whose} list until you add it. Drafts wait here if you leave.
              </p>
            </div>
            <Button
              variant="quiet"
              onClick={addAll}
              disabled={addingAll || reviewable.length === 0}
              className="w-full sm:w-auto"
            >
              <Icon name="check" />
              <span>Add all {reviewable.length > 0 ? reviewable.length : ""}</span>
            </Button>
          </div>
          {lookupFailed && (
            <p role="alert" className="mb-3 rounded-control bg-berry-wash px-3 py-2 text-berry">
              Some links couldn&apos;t be looked up just now.{" "}
              <button
                type="button"
                className="font-bold underline"
                onClick={() => setLookupFailed(false)}
              >
                Try again
              </button>
            </p>
          )}
          <p role="status" data-testid="drafts-status" className="mb-3 font-semibold empty:hidden">
            {doneMessage}
          </p>
          <ul
            ref={list}
            aria-label="Drafts"
            className="grid gap-3 laptop:grid-cols-2 laptop:gap-x-[22px] laptop:gap-y-[18px]"
          >
            {drafts.map((draft) => (
              // min-w-0: a grid item is as wide as its longest word by default, and an unbroken
              // link would push the draft's buttons off a phone's screen.
              <li key={draft.id} className="min-w-0">
                {draft.lookup === "pending" ? (
                  <WaitingDraft
                    draft={draft}
                    looking={lookingUp.includes(draft.id)}
                    onDiscard={() => discard(draft.id)}
                  />
                ) : (
                  <DraftCard
                    key={`${draft.id}-${retries[draft.id]?.attempt ?? 0}`}
                    draft={draft}
                    kid={kid}
                    initialState={retries[draft.id]}
                    onAdded={() => setDoneMessage(`Added to ${words.whose} list.`)}
                    onDiscard={() => discard(draft.id)}
                  />
                )}
              </li>
            ))}
          </ul>
        </section>
      ) : (
        doneMessage && (
          <p role="status" className="mt-8 font-semibold">
            {doneMessage}{" "}
            <Link href={listHref} className="inline-flex min-h-11 items-center text-ink underline">
              See {words.whose} list
            </Link>
          </p>
        )
      )}
    </>
  );
}

/** A draft whose link hasn't been looked up yet. */
function WaitingDraft({
  draft,
  looking,
  onDiscard,
}: {
  draft: Draft;
  looking: boolean;
  onDiscard: () => void;
}) {
  const titleId = useId();
  return (
    <Card className="grid gap-2 p-4 sm:px-6 sm:py-5" aria-labelledby={titleId} role="group">
      <h3 id={titleId} className="text-label font-semibold wrap-anywhere">
        {linkLabel(draft.url)}
      </h3>
      <p className="text-aside text-ink-soft" data-testid="draft-lookup" data-state="pending">
        {looking ? "Looking up that link…" : "Waiting to be looked up…"}
      </p>
      <div>
        <Button variant="plain" size="sm" onClick={onDiscard}>
          <Icon name="trash" />
          <span>Discard</span>
        </Button>
      </div>
    </Card>
  );
}

/** A looked-up draft: the single-wish editor, adding it to the list or discarding it. */
function DraftCard({
  draft,
  kid,
  initialState,
  onAdded,
  onDiscard,
}: {
  draft: Draft;
  kid?: Kid;
  initialState?: ItemFormState;
  onAdded: () => void;
  onDiscard: () => void;
}) {
  const titleId = useId();
  return (
    <Card className="h-full">
      <div className="px-4 pt-4 sm:px-6 sm:pt-5">
        <h3 id={titleId} className="line-clamp-2 text-label font-semibold wrap-anywhere">
          {draft.title ?? linkLabel(draft.url)}
        </h3>
        <p className="text-caption text-ink-soft wrap-anywhere">From {shopOf(draft.url)}</p>
      </div>
      <ItemForm
        item={null}
        kid={kid}
        draft={draft}
        initialState={initialState}
        words={listWords(kid)}
        titleId={titleId}
        onDone={onAdded}
        onDiscard={onDiscard}
      />
    </Card>
  );
}
