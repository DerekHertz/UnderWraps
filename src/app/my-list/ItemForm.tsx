"use client";

import Link from "next/link";
import {
  useActionState,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { approveDraft } from "@/drafts/actions";
import { kidImportPath, MY_LIST_IMPORT_PATH } from "@/drafts/paths";
import type { Draft } from "@/drafts/store";
import { saveItem, type ItemFormState } from "@/items/actions";
import {
  draftItemInput,
  itemFieldErrors,
  itemFormValues,
  itemInput,
  normalizeProductUrl,
  NOTE_MAX,
  parsePriceCents,
  priceFieldText,
  TITLE_MAX,
  URL_MAX,
  type ItemField,
  type ItemFieldErrors,
  type ItemFormValues,
} from "@/items/input";
import type { EditorItem } from "@/items/store";
import type { Kid } from "@/kids/store";
import { previewLink } from "@/links/actions";
import { OwnerBundle } from "@/ui/bundle/OwnerBundle";
import { Pile } from "@/ui/bundle/Pile";
import { Button, buttonClasses } from "@/ui/Button";
import type { Cloth } from "@/ui/cloth/cloth";
import { cx } from "@/ui/cx";
import { FIELD_BOX as BOX, FIELD_INPUT as INPUT } from "@/ui/Field";
import { Icon } from "@/ui/icons";
import { ProductImage } from "@/ui/ProductImage";
import { Band } from "@/ui/shell/Band";
import type { ListWords } from "./listWords";

const IDLE: ItemFormState = { status: "idle" };

/** Where link autofill stands: looking the link up, or what the last lookup did. */
type Lookup = "idle" | "loading" | "filled" | "nothing";

/** What the status line under the link says: "Found it on everlane.com. Fix anything…". */
function lookupMessage(lookup: Exclude<Lookup, "idle">, url: string | null): string {
  if (lookup === "loading") return "Looking up that link…";
  if (lookup === "nothing") return "Couldn't read details from that link. Fill them in yourself.";
  const host = url ? new URL(url).hostname.replace(/^www\./, "") : null;
  return `Found it${host ? ` on ${host}` : ""}. Fix anything that looks off.`;
}

/** The wish as the form says it is now, for the preview of how givers will see it. */
type Preview = {
  title: string;
  priceCents: number | null;
  imageUrl: string | null;
  priority: boolean;
};

function previewOf(values: ItemFormValues): Preview {
  const price = parsePriceCents(values.price);
  return {
    title: values.title.trim(),
    priceCents: price.ok ? price.cents : null,
    imageUrl: normalizeProductUrl(values.image),
    priority: values.priority,
  };
}

/** What a draft's own lookup found, as the form's status line starts out. */
function draftLookup(draft: Draft | undefined): Lookup {
  return draft?.lookup === "filled" || draft?.lookup === "nothing" ? draft.lookup : "idle";
}

/**
 * Add or edit a wish, or approve an imported draft (#59) into one: the same fields either way. The
 * same `itemInput` the server action uses runs here first, so most mistakes show under their field
 * without a round trip; the server's answer wins when it differs.
 */
export function ItemForm({
  item,
  kid,
  draft,
  startLink,
  notice,
  initialState = IDLE,
  words,
  cloth,
  titleId,
  onDone,
  onDiscard,
  onRemove,
}: {
  item: EditorItem | null;
  /** Whose list an add (or a draft) goes on, when it isn't the signed-in member's own. */
  kid?: Kid;
  /** An imported draft: the form approves it (the wish goes on the list, the draft goes). */
  draft?: Draft;
  /** A link to start a new wish from (a share, #59): filled in and looked up straight away. */
  startLink?: string;
  /** A message above the fields, e.g. why a shared link wasn't filled in. */
  notice?: string;
  /** For a draft that came back from "Approve all" with errors: its messages and values. */
  initialState?: ItemFormState;
  words: ListWords;
  /**
   * The list owner's cloth, for the sheet on the list (add or edit): the title sits on it, as on
   * every page's header, and a preview shows the wish as its bundle. A draft's card has neither.
   */
  cloth?: Cloth;
  titleId: string;
  onDone: () => void;
  /** A draft's Discard button. */
  onDiscard?: () => void;
  /** Editing a wish: its Remove button, which asks first. */
  onRemove?: () => void;
}) {
  const [state, formAction, pending] = useActionState(
    async (previous: ItemFormState, formData: FormData) => {
      const next = await (draft ? approveDraft : saveItem)(previous, formData);
      if (next.status === "saved") onDone();
      return next;
    },
    initialState,
  );
  const [localErrors, setLocalErrors] = useState<ItemFieldErrors | null>(null);
  const errors = localErrors ?? (state.status === "invalid" ? state.errors : {});
  const initial: ItemFormValues =
    state.status === "invalid"
      ? state.values
      : {
          title: item?.title ?? draft?.title ?? "",
          url: item?.url ?? draft?.url ?? startLink ?? "",
          price: priceFieldText(item?.priceCents ?? draft?.priceCents ?? null),
          note: item?.note ?? "",
          image: item?.imageUrl ?? draft?.imageUrl ?? "",
          priority: item?.priority ?? false,
        };
  const [image, setImage] = useState(initial.image);
  const form = useRef<HTMLFormElement>(null);
  const [preview, setPreview] = useState(() => previewOf(initial));
  /** Reads the preview off the form again: after typing, or after a lookup filled fields in. */
  function refreshPreview() {
    if (cloth && form.current) setPreview(previewOf(itemFormValues(new FormData(form.current))));
  }

  function checkFirst(event: FormEvent<HTMLFormElement>) {
    const parsed = (draft ? draftItemInput : itemInput).safeParse(
      itemFormValues(new FormData(event.currentTarget)),
    );
    if (parsed.success) {
      setLocalErrors(null);
      return;
    }
    event.preventDefault();
    const found = itemFieldErrors(parsed.error);
    setLocalErrors(found);
    const first = Object.keys(found)[0];
    event.currentTarget.querySelector<HTMLElement>(`[name="${first}"]`)?.focus();
  }

  const link = useRef<HTMLInputElement>(null);
  const title = useRef<HTMLInputElement>(null);
  const price = useRef<HTMLInputElement>(null);
  const imageInput = useRef<HTMLInputElement>(null);
  const [lookup, setLookup] = useState<Lookup>(startLink ? "loading" : draftLookup(draft));
  // The link the status line is about, which names the shop it found the wish on.
  const [lookupUrl, setLookupUrl] = useState<string | null>(() =>
    startLink ? normalizeProductUrl(startLink) : (draft?.url ?? null),
  );
  // The link last looked up (the saved one for an edit, the imported one for a draft; none yet for
  // a shared link), and which lookup is the latest.
  const lookedUp = useRef(startLink ? null : normalizeProductUrl(initial.url));
  const latest = useRef(0);

  const empty = (input: HTMLInputElement | null) => input !== null && !input.value.trim();

  /**
   * Starts a lookup of `raw` if it is a new link (or `again`, an explicit Fetch, asks for the same
   * one once more) and a field it could fill is still empty: the link, and which lookup this is,
   * for finishLookup. Null when there's nothing to look up.
   */
  function startLookup(raw: string, again = false): { url: string; mine: number } | null {
    const url = normalizeProductUrl(raw);
    if (!url || (url === lookedUp.current && !again)) return null;
    lookedUp.current = url;
    if (![title.current, price.current, imageInput.current].some(empty)) return null;
    return { url, mine: ++latest.current };
  }

  /**
   * Looks the link up after a paste or when the link field is left, once per link. Fetch passes
   * `again`: an explicit ask looks the link up even if it was looked up already, so a lookup that
   * found nothing can be tried again.
   */
  function autofill(raw: string, again = false) {
    const started = startLookup(raw, again);
    if (!started) return;
    setLookup("loading");
    setLookupUrl(started.url);
    void finishLookup(started);
  }

  /**
   * Fills the name, price and picture from the page at `url`, but only fields that are still empty
   * when the answer comes back: anything the user typed, before or during the lookup, stays. An
   * answer for a link the user has since changed is dropped; the new link gets its own lookup.
   */
  async function finishLookup({ url, mine }: { url: string; mine: number }) {
    const preview = await previewLink(url).catch(
      () => ({}) as Awaited<ReturnType<typeof previewLink>>,
    );
    if (mine !== latest.current) return;
    if (normalizeProductUrl(link.current?.value ?? "") !== url) {
      lookedUp.current = null;
      setLookup("idle");
      return;
    }
    const filled: ItemField[] = [];
    if (preview.title && empty(title.current)) {
      title.current!.value = preview.title;
      filled.push("title");
    }
    if (preview.priceCents !== undefined && empty(price.current)) {
      price.current!.value = priceFieldText(preview.priceCents);
      filled.push("price");
    }
    if (preview.imageUrl && empty(imageInput.current)) {
      imageInput.current!.value = preview.imageUrl;
      setImage(preview.imageUrl);
      filled.push("image");
    }
    setLookup(filled.length > 0 ? "filled" : "nothing");
    refreshPreview();
    // A filled field's earlier "required" message no longer applies.
    if (filled.length > 0 && localErrors) {
      setLocalErrors(
        Object.fromEntries(
          Object.entries(localErrors).filter(([name]) => !filled.includes(name as ItemField)),
        ),
      );
    }
  }

  // A shared link is looked up as soon as the form is on screen, as if it had just been pasted (the
  // status line starts at "loading" for it). A second run (React's dev double effects) finds it
  // already looked up and does nothing.
  useEffect(() => {
    const started = startLink ? startLookup(startLink) : null;
    if (started) void finishLookup(started);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, for the link the form opened with
  }, []);

  const id = useId();
  const field = (name: ItemField) => ({
    id: `${id}-${name}`,
    name,
    defaultValue: initial[name],
    "aria-invalid": errors[name] ? true : undefined,
    "aria-describedby": errors[name] ? `${id}-${name}-error` : undefined,
  });
  const adding = !item && !draft;
  const heading = item ? "Edit wish" : "Add a wish";

  const fields = (
    <>
      {notice && (
        <p role="alert" className="mb-4 rounded-control bg-berry-wash px-3 py-2 text-berry">
          {notice}
        </p>
      )}
      <form
        ref={form}
        action={formAction}
        onSubmit={checkFirst}
        onChange={refreshPreview}
        noValidate
        aria-labelledby={titleId}
        data-draft-id={draft?.id}
        className="grid gap-[18px]"
      >
        {item && <input type="hidden" name="itemId" value={item.id} />}
        {draft && <input type="hidden" name="draftId" value={draft.id} />}
        {!item && kid && <input type="hidden" name="kidId" value={kid.id} />}
        <Field
          // A new wish starts from its link: one paste, and the rest fills in. A wish like "Socks"
          // has none (#90); only an imported draft's link is required.
          label={
            draft ? (
              "Product link"
            ) : (
              <>
                {adding ? "Paste a product link" : "Product link"} <Optional />
              </>
            )
          }
          htmlFor={`${id}-url`}
          error={errors.url}
          errorId={`${id}-url-error`}
        >
          <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
            <div className={BOX}>
              <input
                {...field("url")}
                ref={link}
                type="url"
                inputMode="url"
                autoComplete="off"
                placeholder="https://"
                // A new wish starts at its link; an edit starts at its name (#85), since someone
                // fixing a title or price shouldn't land at the end of a long URL.
                data-autofocus={item ? undefined : true}
                onPaste={(event) => {
                  const input = event.currentTarget;
                  // The pasted text lands in the field after this event.
                  setTimeout(() => autofill(input.value));
                }}
                onBlur={(event) => autofill(event.currentTarget.value)}
                className={INPUT}
              />
            </div>
            <Button
              variant="quiet"
              className="min-h-12"
              disabled={lookup === "loading"}
              onClick={() => autofill(link.current?.value ?? "", true)}
            >
              Fetch
            </Button>
          </div>
          <p
            role="status"
            data-testid="link-lookup"
            data-state={lookup}
            // Two lines are always held open, enough for the longest answer at 375px, so the lookup's
            // answer arriving never moves the form's buttons under a finger or a pointer (the panel
            // is anchored at its top on desktop, where one line is enough).
            className={cx(
              // A long shop name breaks inside itself rather than widening the sheet.
              "flex min-h-[2lh] items-start gap-1.5 text-aside font-medium wrap-anywhere laptop:min-h-[1lh]",
              lookup === "filled" ? "text-pine" : "text-ink-soft",
            )}
          >
            {lookup === "filled" && (
              <Icon name="check" size={17} strokeWidth={2.2} className="mt-px flex-none" />
            )}
            {lookup !== "idle" && lookupMessage(lookup, lookupUrl)}
          </p>
        </Field>
        <Field
          label="What is it?"
          htmlFor={`${id}-title`}
          error={errors.title}
          errorId={`${id}-title-error`}
        >
          <div className={BOX}>
            <input
              {...field("title")}
              ref={title}
              maxLength={TITLE_MAX}
              data-autofocus={item ? true : undefined}
              autoComplete="off"
              className={INPUT}
            />
          </div>
        </Field>
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] items-end gap-3.5">
          <Field
            label="Price"
            htmlFor={`${id}-price`}
            error={errors.price}
            errorId={`${id}-price-error`}
          >
            <div className={BOX}>
              <span aria-hidden="true">$</span>
              <input
                {...field("price")}
                ref={price}
                inputMode="decimal"
                autoComplete="off"
                placeholder="0.00"
                className={INPUT}
              />
            </div>
          </Field>
          <label className="flex min-h-12 cursor-pointer items-center gap-[11px] rounded-control border-[1.5px] border-line bg-surface px-[13px] py-1.5 hover:border-ink-soft has-checked:border-ink">
            <input
              type="checkbox"
              name="priority"
              defaultChecked={initial.priority}
              aria-labelledby={`${id}-priority-name`}
              aria-describedby={`${id}-priority-hint`}
              className="size-[22px] flex-none accent-berry"
            />
            <span className="min-w-0">
              <span id={`${id}-priority-name`} className="block text-label font-semibold">
                Top wish
              </span>
              <span id={`${id}-priority-hint`} className="block text-caption text-ink-soft">
                Shows first on {words.whose} list, with a star
              </span>
            </span>
          </label>
        </div>
        <Field
          label={
            <>
              Note for givers <Optional />
            </>
          }
          htmlFor={`${id}-note`}
          error={errors.note}
          errorId={`${id}-note-error`}
        >
          <div className={cx(BOX, "items-stretch")}>
            <textarea
              {...field("note")}
              rows={3}
              maxLength={NOTE_MAX}
              className={cx(INPUT, "resize-y leading-[1.45]")}
            />
          </div>
        </Field>
        <Field
          label={
            <>
              Picture link <Optional />
            </>
          }
          htmlFor={`${id}-image`}
          error={errors.image}
          errorId={`${id}-image-error`}
        >
          <div className={BOX}>
            <ProductImage
              src={normalizeProductUrl(image)}
              className="size-8 flex-none rounded-chip"
              fallback={<Icon name="image" className="flex-none text-ink-soft" />}
            />
            <input
              {...field("image")}
              ref={imageInput}
              type="url"
              inputMode="url"
              autoComplete="off"
              maxLength={URL_MAX}
              placeholder="https://"
              onChange={(event) => setImage(event.currentTarget.value)}
              className={INPUT}
            />
          </div>
          <p className="text-caption text-ink-soft">
            The picture loads from the store&apos;s site.
          </p>
        </Field>
        <div className="mt-1 flex flex-wrap gap-2.5">
          <button
            type="submit"
            disabled={pending}
            className={cx(buttonClasses("primary"), "flex-[1_1_200px]")}
          >
            {item ? "Save changes" : `Add to ${words.whose} list`}
          </button>
          {draft ? (
            <Button variant="quiet" onClick={onDiscard} disabled={pending}>
              <Icon name="trash" />
              <span>Discard</span>
            </Button>
          ) : (
            <>
              <Button variant="quiet" onClick={onDone}>
                Cancel
              </Button>
              {onRemove && (
                <Button
                  variant="plain"
                  onClick={onRemove}
                  disabled={pending}
                  aria-label={item ? `Remove ${item.title}` : undefined}
                >
                  <Icon name="trash" />
                  <span>Remove</span>
                </Button>
              )}
            </>
          )}
        </div>
      </form>
      {adding && (
        <p className="mt-3 flex flex-wrap items-center gap-x-[7px] text-caption text-ink-soft">
          Got a few?
          <Link
            href={kid ? kidImportPath(kid.id) : MY_LIST_IMPORT_PATH}
            className="inline-flex min-h-11 items-center font-semibold text-ink underline"
          >
            Paste several links at once
          </Link>
        </p>
      )}
    </>
  );

  if (!cloth) {
    // A draft's card (its own heading is the card's), or a form with no list around it.
    return (
      <div className="px-4 pt-3 pb-7 sm:px-6 sm:pt-5">
        {!draft && (
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 id={titleId} className="font-display text-[28px] leading-[1.1]">
              {heading}
            </h2>
            <Button variant="plain" size="sm" aria-label="Close" className="-mr-2" onClick={onDone}>
              <Icon name="close" />
            </Button>
          </div>
        )}
        {fields}
      </div>
    );
  }

  // The sheet on a list (mockups/under-wraps-r2/add.html): the title on the owner's cloth, then
  // the form on snow beside a preview of the wish's bundle.
  return (
    <>
      <Band cloth={cloth} className="band-sheet">
        <div className="flex items-start justify-between gap-3">
          <h2 id={titleId} className="sheet-title">
            {heading}
          </h2>
          <Button
            variant="plain-on-cloth"
            aria-label="Close"
            className="-mt-1 -mr-3"
            onClick={onDone}
          >
            <Icon name="close" />
          </Button>
        </div>
      </Band>
      <div className="sheet-ground">
        <div className="wish-cols">
          <div className="min-w-0">{fields}</div>
          {/* The same wish again, as a picture: inert, so it is no one's Tab stop or reading. */}
          <aside inert aria-hidden="true" className="wish-preview">
            <p className="text-label font-semibold text-ink-soft">How givers will see it</p>
            <Pile label="Preview" cloth={cloth} className="pile-one">
              <OwnerBundle
                wish={{
                  id: item?.id ?? "preview",
                  title: preview.title || "Your wish",
                  priceCents: preview.priceCents,
                  imageUrl: preview.imageUrl,
                  priority: preview.priority,
                }}
                cloth={cloth}
                state="tied"
                onOpen={() => {}}
              />
            </Pile>
          </aside>
        </div>
      </div>
    </>
  );
}

/** "optional", after a field's label. */
function Optional() {
  return <span className="ml-1 text-caption font-normal text-ink-soft">optional</span>;
}

function Field({
  label,
  htmlFor,
  error,
  errorId,
  children,
}: {
  label: ReactNode;
  htmlFor: string;
  error: string | undefined;
  errorId: string;
  children: ReactNode;
}) {
  return (
    <div className="grid min-w-0 content-start gap-1.5">
      <label htmlFor={htmlFor} className="text-label font-semibold">
        {label}
      </label>
      {children}
      {error && (
        <p id={errorId} className="text-label font-bold text-berry">
          {error}
        </p>
      )}
    </div>
  );
}
