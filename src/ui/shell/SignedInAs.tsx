"use client";

import Link from "next/link";
import { createContext, use, useId, type ComponentProps, type ReactNode } from "react";

// The account links' description, "Signed in as …", is an element that streams in with the viewer
// (src/app/SignedInHeader.tsx), so the links themselves never change. Its id is this bar's own: the
// router keeps earlier pages' bars in the document, hidden, and a shared id would describe this
// bar's links with theirs.

const SignedInAsId = createContext<string | undefined>(undefined);

/** One bar's scope for the id. */
export function SignedInAsScope({ children }: { children: ReactNode }) {
  return <SignedInAsId value={useId()}>{children}</SignedInAsId>;
}

/** An account link, described by "Signed in as …" once the viewer is there. */
export function AccountLink(props: ComponentProps<typeof Link>) {
  return <Link {...props} aria-describedby={use(SignedInAsId)} />;
}

/** "Signed in as …", for the account links only: it's not shown itself. */
export function SignedInAsText({ children }: { children: ReactNode }) {
  return (
    <span id={use(SignedInAsId)} hidden>
      {children}
    </span>
  );
}
