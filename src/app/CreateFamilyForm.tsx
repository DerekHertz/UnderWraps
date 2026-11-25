"use client";

import { useActionState, useState } from "react";
import { createFamily, type CreateFamilyState } from "@/family/actions";
import { buttonClasses } from "@/ui/Button";
import { cx } from "@/ui/cx";
import { FIELD } from "@/ui/WelcomeLayout";

/**
 * Name the family. The hint shows the name as everyone will see it; the server validates it, and its
 * message shows under the field instead.
 */
export function CreateFamilyForm() {
  const [state, action, pending] = useActionState<CreateFamilyState, FormData>(createFamily, {});
  const [typed, setTyped] = useState(state.name ?? "");
  const name = typed.trim();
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
          onChange={(event) => setTyped(event.target.value)}
          aria-invalid={state.error ? true : undefined}
          aria-describedby="family-name-hint"
          className={cx(FIELD, "font-normal")}
        />
      </label>
      <p id="family-name-hint" className="text-label wrap-anywhere text-ink-2">
        {state.error ? (
          <span role="alert" className="font-bold text-new-ink">
            {state.error}
          </span>
        ) : name ? (
          <>Everyone will see it as &ldquo;the {name} family&rdquo;.</>
        ) : (
          <>For example, &ldquo;the Whitfield family&rdquo;.</>
        )}
      </p>
      <button type="submit" disabled={pending} className={buttonClasses("primary")}>
        Create family
      </button>
    </form>
  );
}
