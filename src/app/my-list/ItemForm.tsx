"use client";

import { useActionState, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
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
  "flex min-h-12 w-full min-w-0 items-center gap-2 rounded-md border-2 border-line-2 bg-card px-3 focus-within:border-cobalt has-[[aria-invalid]]:border-new-ink";
const INPUT = "min-w-0 flex-1 bg-transparent py-2.5 text-ink outline-none";

const IDLE: ItemFormState = { status: "idle" };

/** Where link autofill stands: looking the link up, or what the last lookup did. */
type Lookup = "idle" | "loading" | "filled" | "nothing";

const LOOKUP_MESSAGES: Record<Exclude<Lookup, "idle">, string> = {
  loading: "Looking up that link…",
  filled: "Filled in from the link. Check it over.",
  nothing: "Couldn't read details from that link. Fill them in yourself.",
};

/**
 * Add or edit a wish. The same `itemInput` the server action uses runs here first, so most
 * mistakes show under their field without a round trip; the server's answer wins when it differs.
 */
export function ItemForm({
  item,
  kid,
  words,
  titleId,
  onDone,
}: {
  item: EditorItem | null;
  /** Whose list an add goes on, when it isn't the signed-in member's own. */
  kid?: Kid;
  words: ListWords;
  titleId: string;
  onDone: () => void;
}) {
  const [state, formAction, pending] = useActionState(
    async (previous: ItemFormState, formData: FormData) => {
      const next = await saveItem(previous, formData);
      if (next.status === "saved") onDone();
      return next;
    },
    IDLE,
  );
  const [localErrors, setLocalErrors] = useState<ItemFieldErrors | null>(null);
  const errors = localErrors ?? (state.status === "invalid" ? state.errors : {});
  const initial: ItemFormValues =
    state.status === "invalid"
      ? state.values
      : {
          title: item?.title ?? "",
          url: item?.url ?? "",
          price: priceFieldText(item?.priceCents ?? null),
          note: item?.note ?? "",
          image: item?.imageUrl ?? "",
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
  const [lookup, setLookup] = useState<Lookup>("idle");
  // The link last looked up (the saved one, for an edit), and which lookup is the latest.
  const lookedUp = useRef(normalizeProductUrl(initial.url));
  const latest = useRef(0);

  /**
   * Fills the name, price and picture from the page at `raw`, but only fields that are still empty
   * when the answer comes back: anything the user typed, before or during the lookup, stays. An
   * answer for a link the user has since changed is dropped; the new link gets its own lookup.
   */
  async function autofill(raw: string) {
    const url = normalizeProductUrl(raw);
    if (!url || url === lookedUp.current) return;
    lookedUp.current = url;
    const empty = (input: HTMLInputElement | null) => input !== null && !input.value.trim();
    if (![title.current, price.current, imageInput.current].some(empty)) return;
    const mine = ++latest.current;
    setLookup("loading");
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
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 id={titleId} className="font-display text-[28px] leading-[1.1]">
          {item ? "Edit wish" : "Add a wish"}
        </h2>
        <Button variant="ghost" size="sm" aria-label="Close" className="-mr-2" onClick={onDone}>
          <Icon name="close" />
        </Button>
      </div>
      <form
        action={formAction}
        onSubmit={checkFirst}
        noValidate
        aria-labelledby={titleId}
        className="grid gap-4"
      >
        {item && <input type="hidden" name="itemId" value={item.id} />}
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
                setTimeout(() => void autofill(input.value));
              }}
              onBlur={(event) => void autofill(event.currentTarget.value)}
              className={INPUT}
            />
          </div>
          <p
            role="status"
            data-testid="link-lookup"
            data-state={lookup}
            className={cx("text-label text-ink-2", lookup === "idle" && "sr-only")}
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
              Picture link <span className="font-normal text-ink-2">optional</span>
            </>
          }
          htmlFor={`${id}-image`}
          error={errors.image}
          errorId={`${id}-image-error`}
        >
          <div className={BOX}>
            <ProductImage
              src={normalizeProductUrl(image)}
              className="size-8 flex-none rounded-sm"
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
          <p className="text-label text-ink-2">The picture loads from the store&apos;s site.</p>
        </Field>
        <Field
          label={
            <>
              Note for your family <span className="font-normal text-ink-2">optional</span>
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
          <label className="flex min-h-12 cursor-pointer items-center gap-3 rounded-md border-2 border-line-2 bg-card px-3 has-checked:border-cobalt">
            <input
              type="checkbox"
              name="priority"
              defaultChecked={initial.priority}
              aria-describedby={`${id}-priority-hint`}
              className="size-5 flex-none accent-cobalt"
            />
            <Icon name="star" className="text-new-ink" />
            <span className="font-bold">Top wish</span>
          </label>
          <p id={`${id}-priority-hint`} className="text-label text-ink-2">
            Shows first on {words.whose} list, with a tag the family can see.
          </p>
        </div>
        <div className="mt-1 flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
          <Button variant="ghost" onClick={onDone}>
            Cancel
          </Button>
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
        <p id={errorId} className="text-label font-bold text-new-ink">
          {error}
        </p>
      )}
    </div>
  );
}
