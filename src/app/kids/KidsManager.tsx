"use client";

import Link from "next/link";
import { useActionState, useId, useRef, useState, type ReactNode, type RefObject } from "react";
import { useFormStatus } from "react-dom";
import { addKidAction, removeKidAction, renameKidAction, type KidNameState } from "@/kids/actions";
import { KID_NAME_MAX } from "@/kids/limits";
import { kidListPath } from "@/kids/paths";
import type { ManagedKid } from "@/kids/store";
import { Button, buttonClasses } from "@/ui/Button";
import { Card } from "@/ui/Card";
import { cx } from "@/ui/cx";
import { EmptyState } from "@/ui/EmptyState";
import { FIELD, LABEL } from "@/ui/Field";
import { Icon } from "@/ui/icons";
import { PersonBundle } from "@/ui/cloth/PersonBundle";
import { Sheet } from "@/ui/Sheet";

const IDLE: KidNameState = { status: "idle" };

type Content = { kind: "rename" | "remove"; kid: ManagedKid };
/** One showing of the sheet. A new showing gets a new id, even for the same kid. */
type Open = Content & { id: number };

/** "No wishes yet", "1 wish", "9 wishes", as on the family home. */
function wishCount(n: number) {
  if (n === 0) return "No wishes yet";
  return n === 1 ? "1 wish" : `${n} wishes`;
}

/** "Kids I manage": add a kid, rename, remove (with confirm), and open each kid's list editor. */
export function KidsManager({ kids }: { kids: ManagedKid[] }) {
  const [open, setOpen] = useState<Open | null>(null);
  // The showing on screen now, read by saves and removes that finish after the user moved on.
  const showing = useRef<number | null>(null);
  const shown = useRef(0);
  const opener = useRef<HTMLElement | null>(null);
  const nameField = useRef<HTMLInputElement>(null);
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
    // Back to the button that opened the sheet; after a remove that row is gone, so the name field.
    const back = opener.current?.isConnected ? opener.current : nameField.current;
    requestAnimationFrame(() => back?.focus());
  }

  return (
    <div className="grid gap-[30px] laptop:grid-cols-[minmax(0,1fr)_340px] laptop:items-start laptop:gap-10">
      <section aria-labelledby="kids-heading" className="grid content-start gap-3">
        <h2
          id="kids-heading"
          className="flex flex-wrap items-baseline gap-x-2.5 font-display text-section"
        >
          Your kids
          {kids.length > 0 && (
            <small className="font-body text-aside font-medium text-ink-soft">
              {kids.length === 1 ? "1 kid" : `${kids.length} kids`}
            </small>
          )}
        </h2>
        {kids.length === 0 ? (
          <EmptyState title="No kids yet" cloth="cloud">
            Add a kid and their list shows up on the family home, with you as its keeper.
          </EmptyState>
        ) : (
          // People are rows in one white panel (DESIGN.md "Panels and people"): each kid's bundle
          // and name, then what you can do with their list. The actions sit under the name until
          // the panel itself (not the window: the Add a kid rail shares it) has room for both.
          <ul
            aria-label="Kids I manage"
            className="@container grid rounded-panel bg-surface shadow-panel [&>li+li]:border-t [&>li+li]:border-line"
          >
            {kids.map((kid) => (
              <li
                key={kid.id}
                className="grid gap-x-4 gap-y-2 py-3 pr-3 pl-2.5 @min-[40rem]:grid-cols-[minmax(0,1fr)_fit-content(60%)] @min-[40rem]:items-center laptop:pr-[18px] laptop:pl-3.5"
              >
                <div className="flex min-h-14 min-w-0 items-center gap-3">
                  <PersonBundle memberId={kid.id} size={56} />
                  <span className="grid min-w-0">
                    <b className="text-[16px] font-semibold wrap-anywhere">{kid.displayName}</b>
                    <small className="text-aside text-ink-soft">
                      Kid · {wishCount(kid.itemCount)}
                    </small>
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 min-[480px]:pl-[68px] @min-[40rem]:justify-end @min-[40rem]:pl-0">
                  {/* A long name wraps inside the button rather than push the page sideways. */}
                  <Link
                    href={kidListPath(kid.id)}
                    className={cx(
                      buttonClasses("quiet", "sm"),
                      "max-w-full py-2 whitespace-normal!",
                    )}
                  >
                    <Icon name="edit" size={18} />
                    <span className="min-w-0 wrap-anywhere">
                      Edit {kid.displayName}&apos;s list
                    </span>
                  </Link>
                  <Button
                    variant="plain"
                    size="sm"
                    aria-label={`Rename ${kid.displayName}`}
                    onClick={() => show({ kind: "rename", kid })}
                  >
                    Rename
                  </Button>
                  <Button
                    variant="plain"
                    size="sm"
                    aria-label={`Remove ${kid.displayName}`}
                    onClick={() => show({ kind: "remove", kid })}
                  >
                    <Icon name="trash" size={18} />
                    <span>Remove</span>
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <AddKidForm nameField={nameField} />

      <Sheet open={open !== null} onClose={() => open && close(open.id)} labelledBy={sheetTitle}>
        {open?.kind === "rename" ? (
          <RenameForm
            key={open.id}
            kid={open.kid}
            titleId={sheetTitle}
            onDone={() => close(open.id)}
          />
        ) : open ? (
          <RemoveConfirm
            key={open.id}
            kid={open.kid}
            titleId={sheetTitle}
            onDone={() => close(open.id)}
          />
        ) : null}
      </Sheet>
    </div>
  );
}

function AddKidForm({ nameField }: { nameField: RefObject<HTMLInputElement | null> }) {
  const [state, action, pending] = useActionState(addKidAction, IDLE);
  const id = useId();
  const error = state.status === "invalid" ? state.error : undefined;
  return (
    <Card
      role="region"
      aria-labelledby={`${id}-title`}
      className="grid content-start gap-3 p-4 laptop:sticky laptop:top-6 laptop:p-5"
    >
      <div>
        <h2 id={`${id}-title`} className="font-display text-section">
          Add a kid
        </h2>
        <p className="mt-0.5 text-label text-ink-soft">
          Everyone in the family sees their list. You keep it for them.
        </p>
      </div>
      <form action={action} aria-labelledby={`${id}-title`} noValidate className="grid gap-3">
        <NameField
          id={`${id}-name`}
          label="Kid's name"
          defaultValue={state.status === "invalid" ? state.name : ""}
          error={error}
          inputRef={nameField}
        />
        <button type="submit" disabled={pending} className={buttonClasses("primary")}>
          <Icon name="plus" />
          <span>Add kid</span>
        </button>
      </form>
    </Card>
  );
}

function NameField({
  id,
  label,
  defaultValue,
  error,
  inputRef,
  autoFocus = false,
}: {
  id: string;
  label: string;
  defaultValue: string;
  error: string | undefined;
  inputRef?: RefObject<HTMLInputElement | null>;
  autoFocus?: boolean;
}) {
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className={LABEL}>
        {label}
      </label>
      <input
        ref={inputRef}
        id={id}
        name="name"
        maxLength={KID_NAME_MAX}
        autoComplete="off"
        defaultValue={defaultValue}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        data-autofocus={autoFocus || undefined}
        className={FIELD}
      />
      {error && (
        <p id={`${id}-error`} className="text-label font-semibold text-berry">
          {error}
        </p>
      )}
    </div>
  );
}

function RenameForm({
  kid,
  titleId,
  onDone,
}: {
  kid: ManagedKid;
  titleId: string;
  onDone: () => void;
}) {
  const [state, action, pending] = useActionState(
    async (previous: KidNameState, formData: FormData) => {
      const next = await renameKidAction(previous, formData);
      if (next.status === "saved") onDone();
      return next;
    },
    IDLE,
  );
  const id = useId();
  return (
    <form action={action} noValidate className="grid gap-4 px-6 pt-6 pb-7">
      <input type="hidden" name="kidId" value={kid.id} />
      <h2 id={titleId} className="font-display text-title break-words">
        Rename {kid.displayName}
      </h2>
      <NameField
        id={`${id}-name`}
        label="Name"
        defaultValue={state.status === "invalid" ? state.name : kid.displayName}
        error={state.status === "invalid" ? state.error : undefined}
        autoFocus
      />
      <div className="flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
        <Button variant="plain" onClick={onDone}>
          Cancel
        </Button>
        <button type="submit" disabled={pending} className={buttonClasses("primary")}>
          Save name
        </button>
      </div>
    </form>
  );
}

function RemoveConfirm({
  kid,
  titleId,
  onDone,
}: {
  kid: ManagedKid;
  titleId: string;
  onDone: () => void;
}) {
  return (
    <form
      action={async (formData) => {
        await removeKidAction(formData);
        onDone();
      }}
      className="grid gap-4 px-6 pt-6 pb-7"
    >
      <input type="hidden" name="kidId" value={kid.id} />
      <h2 id={titleId} className="font-display text-title break-words">
        Remove {kid.displayName}?
      </h2>
      <p className="text-ink-soft">
        <b className="text-ink">{kid.displayName}&apos;s list</b>
        {kid.itemCount > 0 && ` and its ${wishCount(kid.itemCount)}`} will be deleted for everyone
        in the family. This can&apos;t be undone.
      </p>
      <div className="flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
        <Button variant="plain" onClick={onDone} data-autofocus>
          Keep {kid.displayName}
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
