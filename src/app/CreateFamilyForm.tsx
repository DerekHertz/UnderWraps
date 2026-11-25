"use client";

import { useActionState } from "react";
import { createFamily, type CreateFamilyState } from "@/family/actions";
import { buttonClasses } from "@/ui/Button";
import { cx } from "@/ui/cx";
import { FIELD } from "@/ui/WelcomeLayout";

/** Name the family. The server validates the name; its message shows under the field. */
export function CreateFamilyForm() {
  const [state, action, pending] = useActionState<CreateFamilyState, FormData>(createFamily, {});
  return (
    <form action={action} aria-label="Create family" className="grid gap-3">
      <label className="grid gap-1 text-label font-bold">
        Family name
        <input
          name="name"
          required
          maxLength={80}
          autoComplete="off"
          placeholder="Whitfield"
          defaultValue={state.name}
          aria-invalid={state.error ? true : undefined}
          aria-describedby="family-name-hint"
          className={cx(FIELD, "font-normal")}
        />
      </label>
      <p id="family-name-hint" className="text-label text-ink-2">
        {state.error ? (
          <span role="alert" className="font-bold text-new-ink">
            {state.error}
          </span>
        ) : (
          <>Everyone will see it as &ldquo;the Whitfield family&rdquo;.</>
        )}
      </p>
      <button type="submit" disabled={pending} className={buttonClasses("primary")}>
        Create family
      </button>
    </form>
  );
}
