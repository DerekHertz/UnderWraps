"use client";

import { useActionState, useId } from "react";
import { renameSelfAction, type DisplayNameState } from "@/account/actions";
import { DISPLAY_NAME_MAX } from "@/account/input";
import type { MemberId } from "@/db/ids";
import { buttonClasses } from "@/ui/Button";
import { cx } from "@/ui/cx";

const IDLE: DisplayNameState = { status: "idle" };
const FIELD =
  "min-h-12 w-full min-w-0 rounded-md border-2 border-line-2 bg-card px-3 text-ink outline-none focus:border-cobalt aria-invalid:border-new-ink";

/** Your name in the family, the one on your card on the family home. */
export function DisplayNameForm({
  memberId,
  displayName,
}: {
  memberId: MemberId;
  displayName: string;
}) {
  const [state, action, pending] = useActionState(renameSelfAction, IDLE);
  const id = useId();
  const error = state.status === "invalid" ? state.error : undefined;
  return (
    <form action={action} noValidate className="grid gap-3 border-t-2 border-line pt-4">
      <input type="hidden" name="memberId" value={memberId} />
      <div className="grid gap-1.5">
        <label htmlFor={`${id}-name`} className="text-label font-bold">
          Your name in the family
        </label>
        <input
          id={`${id}-name`}
          name="name"
          maxLength={DISPLAY_NAME_MAX}
          autoComplete="name"
          defaultValue={state.status === "invalid" ? state.name : displayName}
          aria-invalid={error ? true : undefined}
          aria-describedby={`${id}-hint`}
          className={FIELD}
        />
        <p
          id={`${id}-hint`}
          className={cx("text-label", error ? "font-bold text-new-ink" : "text-ink-2")}
        >
          {error ?? "Everyone in the family sees this on your list."}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={pending} className={buttonClasses("primary", "sm")}>
          Save name
        </button>
        <p role="status" className="text-label font-bold text-ink-2">
          {state.status === "saved" && !pending ? "Saved." : ""}
        </p>
      </div>
    </form>
  );
}
