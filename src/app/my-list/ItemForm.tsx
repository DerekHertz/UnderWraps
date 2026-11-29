"use client";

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
import type { Draft } from "@/drafts/store";
import { saveItem, type ItemFormState } from "@/items/actions";
import {
  itemFieldErrors,
  itemFormValues,
  itemInput,
  normalizeProductUrl,
  NOTE_MAX,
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
import { Button, buttonClasses } from "@/ui/Button";
import { cx } from "@/ui/cx";
import { Icon } from "@/ui/icons";
import { ProductImage } from "@/ui/ProductImage";
import type { ListWords } from "./listWords";

const BOX =
  "flex min-h-12 w-full min-w-0 items-center gap-2 rounded-control border-2 border-line bg-surface px-3 focus-within:border-ink has-[[aria-invalid]]:border-berry";
const INPUT = "min-w-0 flex-1 bg-transparent py-2.5 text-ink outline-none";

const IDLE: ItemFormState = { status: "idle" };

/** Where link autofill stands: looking the link up, or what the last lookup did. */
type Lookup = "idle" | "loading" | "filled" | "nothing";

const LOOKUP_MESSAGES: Record<Exclude<Lookup, "idle">, string> = {
  loading: "Looking up that link…",
  filled: "Filled in from the link. Check it over.",
  nothing: "Couldn't read details from that link. Fill them in yourself.",
};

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

  function checkFirst(event: FormEvent<HTMLFormElement>) {
    const parsed = itemInput.safeParse(itemFormValues(new FormData(event.currentTarget)));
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
  // The link last looked up (the saved one for an edit, the imported one for a draft; none yet for
  // a shared link), and which lookup is the latest.
  const lookedUp = useRef(startLink ? null : normalizeProductUrl(initial.url));
  const latest = useRef(0);

  const empty = (input: HTMLInputElement | null) => input !== null && !input.value.trim();

  /**
   * Starts a lookup of `raw` if it is a new link and a field it could fill is still empty: the
   * link, and which lookup this is, for finishLookup. Null when there's nothing to look up.
   */
  function startLookup(raw: string): { url: string; mine: number } | null {
    const url = normalizeProductUrl(raw);
    if (!url || url === lookedUp.current) return null;
    lookedUp.current = url;
    if (![title.current, price.current, imageInput.current].some(empty)) return null;
    return { url, mine: ++latest.current };
  }

  /** Looks the link up after a paste or when the link field is left. */
  function autofill(raw: string) {
    const started = startLookup(raw);
    if (!started) return;
    setLookup("loading");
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

  return (
    <div className="px-4 pt-3 pb-7 sm:px-6 sm:pt-5">
      {!draft && (
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 id={titleId} className="font-display text-[28px] leading-[1.1]">
            {item ? "Edit wish" : "Add a wish"}
          </h2>
          <Button variant="plain" size="sm" aria-label="Close" className="-mr-2" onClick={onDone}>
            <Icon name="close" />
          </Button>
        </div>
      )}
      {notice && (
        <p role="alert" className="mb-3 rounded-control bg-berry-wash px-3 py-2 text-berry">
          {notice}
        </p>
      )}
      <form
        action={formAction}
        onSubmit={checkFirst}
        noValidate
        aria-labelledby={titleId}
        data-draft-id={draft?.id}
        className="grid gap-4"
      >
        {item && <input type="hidden" name="itemId" value={item.id} />}
        {draft && <input type="hidden" name="draftId" value={draft.id} />}
        {!item && kid && <input type="hidden" name="kidId" value={kid.id} />}
        <Field
          label="Product link"
          htmlFor={`${id}-url`}
          error={errors.url}
          errorId={`${id}-url-error`}
        >
          <div className={BOX}>
            <Icon name="link" />
            <input
              {...field("url")}
              ref={link}
              type="url"
              inputMode="url"
              autoComplete="off"
              placeholder="https://"
              data-autofocus
              onPaste={(event) => {
                const input = event.currentTarget;
                // The pasted text lands in the field after this event.
                setTimeout(() => autofill(input.value));
              }}
              onBlur={(event) => autofill(event.currentTarget.value)}
              className={INPUT}
            />
          </div>
          <p
            role="status"
            data-testid="link-lookup"
            data-state={lookup}
            // Two lines are always held open, enough for the longest answer at 375px, so the lookup's
            // answer arriving never moves the form's buttons under a finger or a pointer (the panel
            // is anchored at its top on desktop, where one line is enough).
            className="min-h-[2lh] text-label text-ink-soft laptop:min-h-[1lh]"
          >
            {lookup !== "idle" && LOOKUP_MESSAGES[lookup]}
          </p>
        </Field>
        <div className="grid grid-cols-[minmax(0,1fr)_128px] gap-3">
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
                autoComplete="off"
                className={INPUT}
              />
            </div>
          </Field>
          <Field
            label="Price"
            htmlFor={`${id}-price`}
            error={errors.price}
            errorId={`${id}-price-error`}
          >
            <div className={cx(BOX, "font-bold")}>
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
        </div>
        <Field
          label={
            <>
              Picture link <span className="font-normal text-ink-soft">optional</span>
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
              fallback={<Icon name="image" />}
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
          <p className="text-label text-ink-soft">The picture loads from the store&apos;s site.</p>
        </Field>
        <Field
          label={
            <>
              Note for your family <span className="font-normal text-ink-soft">optional</span>
            </>
          }
          htmlFor={`${id}-note`}
          error={errors.note}
          errorId={`${id}-note-error`}
        >
          <div className={BOX}>
            <textarea
              {...field("note")}
              rows={2}
              maxLength={NOTE_MAX}
              className={cx(INPUT, "resize-none")}
            />
          </div>
        </Field>
        <div className="grid gap-1.5">
          <label className="flex min-h-12 cursor-pointer items-center gap-3 rounded-control border-2 border-line bg-surface px-3 has-checked:border-ink">
            <input
              type="checkbox"
              name="priority"
              defaultChecked={initial.priority}
              aria-describedby={`${id}-priority-hint`}
              className="size-5 flex-none accent-berry"
            />
            <Icon name="star" className="text-berry" />
            <span className="font-bold">Top wish</span>
          </label>
          <p id={`${id}-priority-hint`} className="text-label text-ink-soft">
            Shows first on {words.whose} list, with a tag the family can see.
          </p>
        </div>
        <div className="mt-1 flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
          {draft ? (
            <Button variant="plain" onClick={onDiscard} disabled={pending}>
              <Icon name="trash" />
              <span>Discard</span>
            </Button>
          ) : (
            <>
              {onRemove && (
                <Button
                  variant="plain"
                  onClick={onRemove}
                  disabled={pending}
                  className="sm:mr-auto"
                  aria-label={item ? `Remove ${item.title}` : undefined}
                >
                  <Icon name="trash" />
                  <span>Remove</span>
                </Button>
              )}
              <Button variant="plain" onClick={onDone}>
                Cancel
              </Button>
            </>
          )}
          <button type="submit" disabled={pending} className={buttonClasses("primary")}>
            {item ? (
              "Save changes"
            ) : (
              <>
                <Icon name="plus" />
                <span>Add to {words.whose} list</span>
              </>
            )}
          </button>
        </div>
      </form>
    </div>
  );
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
      <label htmlFor={htmlFor} className="text-label font-bold">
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
