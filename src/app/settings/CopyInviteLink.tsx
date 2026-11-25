"use client";

import { useRef, useState } from "react";
import { Button } from "@/ui/Button";
import { Icon } from "@/ui/icons";
import { FIELD } from "@/ui/WelcomeLayout";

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
          className={`${FIELD} font-normal text-ink-2`}
        />
      </label>
      <Button variant="secondary" onClick={copy}>
        <Icon name="copy" />
        <span>Copy invite link</span>
      </Button>
      <p role="status" className="min-h-[1lh] text-label text-me-ink">
        {status}
      </p>
    </div>
  );
}
