"use client";

import { useActionState, useId, useRef, useState } from "react";
import { removeMemberAction, type RemoveMemberState } from "@/family/actions";
import type { BlockingKid } from "@/family/store";
import type { MemberId } from "@/db/ids";
import { wishCount } from "@/lists/labels";
import { Button, buttonClasses } from "@/ui/Button";
import { cx } from "@/ui/cx";
import { FamilyChanged } from "@/ui/FamilyChanged";
import { Icon } from "@/ui/icons";
import { Sheet } from "@/ui/Sheet";

const IDLE: RemoveMemberState = { status: "idle" };
const TITLE = "font-display text-[28px] leading-[1.1] break-words";

type Target = { id: MemberId; displayName: string; itemCount: number };

/** "Remove from family" on an adult's page. Only the family's creator gets this (getMemberList). */
export function RemoveMember({ member, blockedBy }: { member: Target; blockedBy: BlockingKid[] }) {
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
    <>
      <button
        ref={opener}
        type="button"
        className={cx(buttonClasses("plain", "sm"), "-ml-3")}
        onClick={() => {
          setShowing((n) => n + 1);
          setOpen(true);
        }}
      >
        <Icon name="trash" />
        <span>Remove from family</span>
      </button>
      <RemoveSheet
        key={showing}
        open={open}
        member={member}
        blockedBy={blockedBy}
        titleId={titleId}
        onClose={close}
      />
    </>
  );
}

/** The sheet and the removal it sends. It can't be dismissed while the removal is in flight. */
function RemoveSheet({
  open,
  member,
  blockedBy: previewBlockedBy,
  titleId,
  onClose,
}: {
  open: boolean;
  member: Target;
  blockedBy: BlockingKid[];
  titleId: string;
  onClose: () => void;
}) {
  const [state, action, pending] = useActionState(removeMemberAction, IDLE);
  // After "retry" the page has re-rendered, so the preview is current again.
  const blockedBy = state.status === "blocked" ? state.kids : previewBlockedBy;
  const name = member.displayName;

  return (
    <Sheet open={open} busy={pending} onClose={onClose} labelledBy={titleId}>
      {blockedBy.length > 0 ? (
        <div className="grid gap-4 px-6 pt-6 pb-7">
          <h2 id={titleId} className={TITLE}>
            You can&apos;t remove {name} yet
          </h2>
          <p className="text-ink-soft">
            {name} is the only one managing {blockedBy.length === 1 ? "this kid" : "these kids"}.
            Ask {name} to remove {blockedBy.length === 1 ? "them" : "them all"} from Kids I manage
            first.
          </p>
          <ul aria-label={`Kids only ${name} manages`} className="grid gap-1">
            {blockedBy.map((kid) => (
              <li key={kid.id} className="font-bold break-words">
                {kid.displayName}
              </li>
            ))}
          </ul>
          <div className="flex justify-end">
            <Button variant="primary" onClick={onClose} data-autofocus>
              OK
            </Button>
          </div>
        </div>
      ) : (
        <form action={action} className="grid gap-4 px-6 pt-6 pb-7">
          <input type="hidden" name="memberId" value={member.id} />
          {state.status === "retry" && <FamilyChanged />}
          <h2 id={titleId} className={TITLE}>
            Remove {name} from the family?
          </h2>
          <p className="text-ink-soft">
            <b className="text-ink">{name}&apos;s list</b>
            {member.itemCount > 0 && ` and its ${wishCount(member.itemCount).toLowerCase()}`} will
            be deleted for everyone, and gifts {name} said they&apos;d get go back to open. This
            can&apos;t be undone.
          </p>
          <p className="text-label text-ink-soft">
            {name} can rejoin with the family&apos;s invite link. To stop that, reset the link in
            Settings.
          </p>
          <div className="flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
            <Button variant="plain" onClick={onClose} disabled={pending} data-autofocus>
              Keep {name}
            </Button>
            <button type="submit" disabled={pending} className={buttonClasses("primary")}>
              <Icon name="trash" />
              <span>{pending ? "Removing…" : "Remove"}</span>
            </button>
          </div>
        </form>
      )}
    </Sheet>
  );
}
