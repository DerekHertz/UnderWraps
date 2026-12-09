"use client";

import {
  useActionState,
  useId,
  useRef,
  useState,
  useTransition,
  type FormEvent,
  type ReactNode,
} from "react";
import { NOTE_MAX, TITLE_MAX, URL_MAX } from "@/items/input";
import { firstName } from "@/lists/labels";
import { Button, buttonClasses } from "@/ui/Button";
import { cx } from "@/ui/cx";
import { FIELD_BOX as BOX, FIELD_INPUT as INPUT } from "@/ui/Field";
import { Icon } from "@/ui/icons";
import { Sheet } from "@/ui/Sheet";
import { removeOffListGift, saveOffListGift, type OffListFormState } from "./actions";
import {
  offListFieldErrors,
  offListFormValues,
  offListInput,
  type OffListField,
  type OffListFieldErrors,
} from "./input";

const IDLE: OffListFormState = { status: "idle" };
const TITLE = "font-display text-[28px] leading-[1.1] break-words";

export type OffListRecipient = { id: string; displayName: string };

/** A gift the viewer gave, as the sheet edits it. */
export type EditableOffListGift = {
  id: string;
  title: string;
  url: string | null;
  note: string | null;
};

/**
 * The sheet that records a gift bought off `recipient`'s list (DER-90), or edits or removes one the
 * viewer gave, wherever it's opened from: the member page and the shopping list (DER-105). `open`
 * shows it and hands focus back to `from` when it closes; render `sheet` once, beside the buttons.
 */
export function useOffListSheet(recipient: OffListRecipient) {
  const titleId = useId();
  const [editing, setEditing] = useState<EditableOffListGift | "new" | null>(null);
  // Bumped on each showing, so the sheet (and its answer from the server) starts fresh each time.
  const [showing, setShowing] = useState(0);
  const opener = useRef<HTMLElement | null>(null);

  function open(gift: EditableOffListGift | "new", from: HTMLElement) {
    opener.current = from;
    setShowing((n) => n + 1);
    setEditing(gift);
  }

  function close() {
    setEditing(null);
    requestAnimationFrame(() => opener.current?.focus());
  }

  const sheet = (
    <OffListSheet
      key={showing}
      open={editing !== null}
      gift={editing === "new" ? null : editing}
      recipient={recipient}
      titleId={titleId}
      onClose={close}
    />
  );
  return { open, sheet };
}

function OffListSheet({
  open,
  gift,
  recipient,
  titleId,
  onClose,
}: {
  open: boolean;
  gift: EditableOffListGift | null;
  recipient: OffListRecipient;
  titleId: string;
  onClose: () => void;
}) {
  const [state, formAction, pending] = useActionState(
    async (previous: OffListFormState, formData: FormData) => {
      const next = await saveOffListGift(previous, formData);
      if (next.status === "saved") onClose();
      return next;
    },
    IDLE,
  );
  const [removing, startRemoving] = useTransition();
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [localErrors, setLocalErrors] = useState<OffListFieldErrors | null>(null);
  const errors = localErrors ?? (state.status === "invalid" ? state.errors : {});
  const initial =
    state.status === "invalid"
      ? state.values
      : { title: gift?.title ?? "", url: gift?.url ?? "", note: gift?.note ?? "" };
  const id = useId();
  const busy = pending || removing;
  const first = firstName(recipient.displayName);

  function checkFirst(event: FormEvent<HTMLFormElement>) {
    const parsed = offListInput.safeParse(offListFormValues(new FormData(event.currentTarget)));
    if (parsed.success) {
      setLocalErrors(null);
      return;
    }
    event.preventDefault();
    const found = offListFieldErrors(parsed.error);
    setLocalErrors(found);
    const name = Object.keys(found)[0];
    event.currentTarget.querySelector<HTMLElement>(`[name="${name}"]`)?.focus();
  }

  function remove() {
    if (!gift) return;
    const formData = new FormData();
    formData.set("giftId", gift.id);
    startRemoving(async () => {
      await removeOffListGift(formData);
      onClose();
    });
  }

  const field = (name: OffListField) => ({
    id: `${id}-${name}`,
    name,
    defaultValue: initial[name],
    "aria-invalid": errors[name] ? true : undefined,
    "aria-describedby": errors[name] ? `${id}-${name}-error` : undefined,
  });

  return (
    <Sheet open={open} busy={busy} onClose={onClose} labelledBy={titleId}>
      {confirmRemove && gift ? (
        <div className="grid gap-4 px-6 pt-6 pb-7">
          <h2 id={titleId} className={TITLE}>
            Remove {gift.title}?
          </h2>
          <p className="text-ink-soft">The family won’t see it any more.</p>
          <div className="flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
            <Button
              variant="plain"
              onClick={() => setConfirmRemove(false)}
              disabled={busy}
              data-autofocus
            >
              Keep it
            </Button>
            <Button variant="primary" onClick={remove} disabled={busy}>
              <Icon name="trash" />
              <span>{removing ? "Removing…" : "Remove"}</span>
            </Button>
          </div>
        </div>
      ) : (
        <form
          action={formAction}
          onSubmit={checkFirst}
          noValidate
          aria-labelledby={titleId}
          className="grid gap-[18px] px-6 pt-6 pb-7"
        >
          {gift ? (
            <input type="hidden" name="giftId" value={gift.id} />
          ) : (
            <input type="hidden" name="recipientId" value={recipient.id} />
          )}
          <div className="grid gap-2">
            <div className="flex items-start justify-between gap-3">
              <h2 id={titleId} className={TITLE}>
                {gift ? "Edit gift" : `Something for ${first}`}
              </h2>
              <Button
                variant="plain"
                size="sm"
                aria-label="Close"
                className="-mt-1 -mr-3"
                onClick={onClose}
                disabled={busy}
              >
                <Icon name="close" />
              </Button>
            </div>
            <p className="text-ink-soft">
              Everyone else in the family will see it, so nobody buys it twice. {first} won’t.
            </p>
          </div>
          <Field label="What did you get?" name="title" id={id} error={errors.title}>
            <div className={BOX}>
              <input
                {...field("title")}
                maxLength={TITLE_MAX}
                autoComplete="off"
                data-autofocus
                className={INPUT}
              />
            </div>
          </Field>
          <Field
            label={
              <>
                Link <Optional />
              </>
            }
            name="url"
            id={id}
            error={errors.url}
          >
            <div className={BOX}>
              <input
                {...field("url")}
                type="url"
                inputMode="url"
                autoComplete="off"
                maxLength={URL_MAX}
                placeholder="https://"
                className={INPUT}
              />
            </div>
          </Field>
          <Field
            label={
              <>
                Note <Optional />
              </>
            }
            name="note"
            id={id}
            error={errors.note}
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
          <div className="mt-1 flex flex-wrap gap-2.5">
            <button
              type="submit"
              disabled={busy}
              className={cx(buttonClasses("primary"), "flex-[1_1_200px]")}
            >
              {gift ? "Save changes" : "Add gift"}
            </button>
            <Button variant="quiet" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            {gift && (
              <Button
                variant="plain"
                onClick={() => setConfirmRemove(true)}
                disabled={busy}
                aria-label={`Remove ${gift.title}`}
              >
                <Icon name="trash" />
                <span>Remove</span>
              </Button>
            )}
          </div>
        </form>
      )}
    </Sheet>
  );
}

function Optional() {
  return <span className="ml-1 text-caption font-normal text-ink-soft">optional</span>;
}

function Field({
  label,
  name,
  id,
  error,
  children,
}: {
  label: ReactNode;
  name: OffListField;
  id: string;
  error: string | undefined;
  children: ReactNode;
}) {
  return (
    <div className="grid min-w-0 content-start gap-1.5">
      <label htmlFor={`${id}-${name}`} className="text-label font-semibold">
        {label}
      </label>
      {children}
      {error && (
        <p id={`${id}-${name}-error`} className="text-label font-bold text-berry">
          {error}
        </p>
      )}
    </div>
  );
}
