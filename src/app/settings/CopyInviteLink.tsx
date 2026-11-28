"use client";

import { useRef, useState } from "react";
import { Button } from "@/ui/Button";
import { Icon } from "@/ui/icons";
import { FIELD } from "@/ui/Field";

/** The invite URL in a read-only field, and a button that copies it. */
export function CopyInviteLink({ url }: { url: string }) {
  const field = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState("");

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setStatus("Copied. Paste it in the family chat.");
    } catch {
      field.current?.select();
      setStatus("Couldn't copy automatically. The link is selected: copy it from the field.");
    }
  }

  return (
    <div className="grid gap-2">
      <label className="grid gap-1 text-label font-bold">
        Invite link
        <input
          ref={field}
          readOnly
          value={url}
          onFocus={(event) => event.currentTarget.select()}
          className={`${FIELD} font-normal text-ink-soft`}
        />
      </label>
      <Button variant="quiet" onClick={copy}>
        <Icon name="copy" />
        <span>Copy invite link</span>
      </Button>
      <p role="status" className="min-h-[1lh] text-label font-semibold text-pine">
        {status}
      </p>
    </div>
  );
}
