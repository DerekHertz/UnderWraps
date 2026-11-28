"use client";

import Link from "next/link";
import { useActionState, useId, useRef, useState } from "react";
import { leaveFamilyAction, type LeaveState } from "@/family/actions";
import type { MemberId } from "@/db/ids";
import type { BlockingKid, FamilySummary } from "@/family/store";
import { KIDS_PATH } from "@/kids/paths";
import { Button, buttonClasses } from "@/ui/Button";
import { cx } from "@/ui/cx";
import { FamilyChanged } from "@/ui/FamilyChanged";
import { Icon } from "@/ui/icons";
import { Sheet } from "@/ui/Sheet";
import { useShowLeftFamilyKept } from "./LeftFamilyKept";

const IDLE: LeaveState = { status: "idle" };
const FIELD =
  "min-h-12 w-full min-w-0 rounded-md border-2 border-line-2 bg-card px-3 text-ink outline-none focus:border-cobalt aria-invalid:border-new-ink";
const TITLE = "font-display text-[28px] leading-[1.1] break-words";

type Preview = { lastAdult: boolean; blockedBy: BlockingKid[] };

/** "Leave family" on /account, and the sheet that confirms it (or says why you can't yet). */
export function LeaveFamily({
  family,
  memberId,
  preview,
}: {
  family: FamilySummary;
  /** Your membership, as this page found it: the server leaves only if it still is. */
  memberId: MemberId;
  preview: Preview;
}) {
  const [open, setOpen] = useState(false);
  // Bumped on each showing, so the sheet (and its answer from the server) starts fresh each time.
  const [showing, setShowing] = useState(0);
  const opener = useRef<HTMLButtonElement>(null);
  const titleId = useId();

  function close() {
    setOpen(false);
    requestAnimationFrame(() => opener.current?.focus());
  }

  return (
    <section
      aria-labelledby={`${titleId}-section`}
      className="grid gap-2 border-t-2 border-line pt-4"
    >
      <h3 id={`${titleId}-section`} className="text-label font-bold">
        Leave the family
      </h3>
      <p className="text-label text-ink-2">
        Your list goes, and gifts you said you&apos;d get open up for someone else.
      </p>
      <button
        ref={opener}
        type="button"
        className={cx(buttonClasses("secondary", "sm"), "justify-self-start")}
        onClick={() => {
          setShowing((n) => n + 1);
          setOpen(true);
        }}
      >
        <Icon name="signOut" />
        <span>Leave family</span>
      </button>
      <LeaveSheet
        key={showing}
        open={open}
        family={family}
        memberId={memberId}
        preview={preview}
        titleId={titleId}
        onClose={close}
      />
    </section>
  );
}

/**
 * The sheet and the leave it sends. It can't be dismissed while the leave is in flight, so it is
 * still here to show the answer. A leave that kept the family refreshes the page, which takes this
 * card away, so that answer goes to LeftFamilyKept above it.
 */
function LeaveSheet({
  open,
  family,
  memberId,
  preview,
  titleId,
  onClose,
}: {
  open: boolean;
  family: FamilySummary;
  memberId: MemberId;
  preview: Preview;
  titleId: string;
  onClose: () => void;
}) {
  const showKept = useShowLeftFamilyKept();
  const [state, action, pending] = useActionState(
    async (previous: LeaveState, formData: FormData) => {
      const next = await leaveFamilyAction(previous, formData);
      if (next.status === "left_family_kept") {
        onClose();
        showKept(family.name);
      }
      return next;
    },
    IDLE,
  );
  // The page's preview, until the server answers with what it found under its locks. "retry"
  // re-rendered the page, so by then the preview is fresh again.
  const fromPreview = state.status === "idle" || state.status === "retry";
  const blockedBy = state.status === "blocked" ? state.kids : fromPreview ? preview.blockedBy : [];
  const lastAdult = state.status === "confirm" || (fromPreview && preview.lastAdult);

  return (
    <Sheet open={open} busy={pending} onClose={onClose} labelledBy={titleId}>
      {blockedBy.length > 0 ? (
        <div className="grid gap-4 px-6 pt-6 pb-7">
          <h2 id={titleId} className={TITLE}>
            You can&apos;t leave yet
          </h2>
          <p className="text-ink-2">
            You&apos;re the only one managing {blockedBy.length === 1 ? "this kid" : "these kids"}.
            Remove {blockedBy.length === 1 ? "them" : "each one"} first, and then you can leave.
          </p>
          <ul aria-label="Kids only you manage" className="grid gap-1">
            {blockedBy.map((kid) => (
              <li key={kid.id} className="font-bold break-words">
                {kid.displayName}
              </li>
            ))}
          </ul>
          <div className="flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
            <Button variant="ghost" onClick={onClose} data-autofocus>
              Close
            </Button>
            <Link href={KIDS_PATH} className={buttonClasses("primary")}>
              Go to Kids I manage
            </Link>
          </div>
        </div>
      ) : (
        <form action={action} className="grid gap-4 px-6 pt-6 pb-7">
          <input type="hidden" name="memberId" value={memberId} />
          {state.status === "retry" && <FamilyChanged />}
          {lastAdult ? (
            <ConfirmDelete
              familyName={state.status === "confirm" ? state.familyName : family.name}
              typed={state.status === "confirm" ? state.typed : ""}
              mismatch={state.status === "confirm" && state.mismatch}
              titleId={titleId}
            />
          ) : (
            <>
              <h2 id={titleId} className={TITLE}>
                Leave the {family.name} family?
              </h2>
              <p className="text-ink-2">
                Your list and its wishes will be deleted for everyone. Gifts you said you&apos;d get
                go back to open, so someone else can get them. You can come back later with an
                invite link.
              </p>
            </>
          )}
          <div className="flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
            <Button
              variant="ghost"
              onClick={onClose}
              disabled={pending}
              data-autofocus={lastAdult ? undefined : true}
            >
              Stay
            </Button>
            <button type="submit" disabled={pending} className={buttonClasses("primary")}>
              <Icon name="signOut" />
              <span>
                {pending ? "Leaving…" : lastAdult ? "Leave and delete family" : "Leave family"}
              </span>
            </button>
          </div>
        </form>
      )}
    </Sheet>
  );
}

function ConfirmDelete({
  familyName,
  typed,
  mismatch,
  titleId,
}: {
  familyName: string;
  typed: string;
  mismatch: boolean;
  titleId: string;
}) {
  const id = useId();
  return (
    <>
      <h2 id={titleId} className={TITLE}>
        Delete the {familyName} family?
      </h2>
      <p className="text-ink-2">
        You&apos;re the last adult in it, so leaving deletes the whole family:{" "}
        <b className="text-ink">every list, wish and kid, and its invite link</b>. This can&apos;t
        be undone.
      </p>
      <div className="grid gap-1.5">
        <label htmlFor={`${id}-name`} className="text-label font-bold">
          Type <span className="break-words">{familyName}</span> to confirm
        </label>
        <input
          id={`${id}-name`}
          name="confirmName"
          defaultValue={typed}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          required
          aria-invalid={mismatch || undefined}
          aria-describedby={mismatch ? `${id}-error` : undefined}
          data-autofocus
          className={FIELD}
        />
        {mismatch && (
          <p id={`${id}-error`} className="text-label font-bold text-new-ink">
            That isn&apos;t the family&apos;s name.
          </p>
        )}
      </div>
    </>
  );
}
