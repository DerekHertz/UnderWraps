"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useActionState, useEffect, useId, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import { leaveFamilyAction, type LeaveState } from "@/family/actions";
import type { MemberId } from "@/db/ids";
import type { BlockingKid, FamilySummary } from "@/family/store";
import { KIDS_PATH } from "@/kids/paths";
import { Button, buttonClasses } from "@/ui/Button";
import { cx } from "@/ui/cx";
import { FamilyChanged } from "@/ui/FamilyChanged";
import { Icon } from "@/ui/icons";
import { Sheet } from "@/ui/Sheet";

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
  const opener = useRef<HTMLButtonElement>(null);
  // Set once you've left: the page under the sheet still shows the family, so closing goes home.
  const left = useRef(false);
  const router = useRouter();
  const titleId = useId();

  function close() {
    if (left.current) {
      router.push("/");
      return;
    }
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
        onClick={() => setOpen(true)}
      >
        <Icon name="signOut" />
        <span>Leave family</span>
      </button>
      <Sheet open={open} onClose={close} labelledBy={titleId}>
        <LeaveSheet
          family={family}
          memberId={memberId}
          preview={preview}
          titleId={titleId}
          onCancel={close}
          onLeft={() => (left.current = true)}
        />
      </Sheet>
    </section>
  );
}

/** Mounted fresh each time the sheet opens, so a past answer never shows on a new showing. */
function LeaveSheet({
  family,
  memberId,
  preview,
  titleId,
  onCancel,
  onLeft,
}: {
  family: FamilySummary;
  memberId: MemberId;
  preview: Preview;
  titleId: string;
  onCancel: () => void;
  onLeft: () => void;
}) {
  const [state, action] = useActionState(leaveFamilyAction, IDLE);
  const kept = state.status === "left_family_kept";
  useEffect(() => {
    if (kept) onLeft();
  }, [kept, onLeft]);
  // The page's preview, until the server answers with what it found under its locks. "retry"
  // re-rendered the page, so by then the preview is fresh again.
  const fromPreview = state.status === "idle" || state.status === "retry";
  const blockedBy = state.status === "blocked" ? state.kids : fromPreview ? preview.blockedBy : [];
  const lastAdult = state.status === "confirm" || (fromPreview && preview.lastAdult);

  if (kept) {
    // You asked to delete the family, but someone joined first: you left, and it's still theirs.
    return (
      <div className="grid gap-4 px-6 pt-6 pb-7">
        <h2 id={titleId} className={TITLE}>
          You left the {family.name} family
        </h2>
        <p role="status" className="text-ink-2">
          Someone joined while you were deciding, so the family wasn&apos;t deleted. It&apos;s still
          there for them.
        </p>
        <div className="flex justify-end">
          <Link href="/" className={buttonClasses("primary")} data-autofocus>
            Done
          </Link>
        </div>
      </div>
    );
  }

  if (blockedBy.length > 0) {
    return (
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
          <Button variant="ghost" onClick={onCancel} data-autofocus>
            Close
          </Button>
          <Link href={KIDS_PATH} className={buttonClasses("primary")}>
            Go to Kids I manage
          </Link>
        </div>
      </div>
    );
  }

  return (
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
            Your list and its wishes will be deleted for everyone. Gifts you said you&apos;d get go
            back to open, so someone else can get them. You can come back later with an invite link.
          </p>
        </>
      )}
      <div className="flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
        <Button variant="ghost" onClick={onCancel} data-autofocus={lastAdult ? undefined : true}>
          Stay
        </Button>
        <Submit>{lastAdult ? "Leave and delete family" : "Leave family"}</Submit>
      </div>
    </form>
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

function Submit({ children }: { children: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className={buttonClasses("primary")}>
      <Icon name="signOut" />
      <span>{children}</span>
    </button>
  );
}
