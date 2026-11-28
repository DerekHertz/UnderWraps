"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { createContext, useContext, useId, useState, type ReactNode } from "react";
import { buttonClasses } from "@/ui/Button";
import { Sheet } from "@/ui/Sheet";

const Show = createContext<(familyName: string) => void>(() => {});

/** Shows the "you left, but the family stays" notice (the leave sheet calls it). */
export function useShowLeftFamilyKept() {
  return useContext(Show);
}

/**
 * Holds the notice for a leave that kept the family. It sits above the family card, because that
 * leave refreshes the page: the card and its leave sheet go, and the notice has to outlive them.
 *
 * It is shown once. Every way out clears it before going home, since Next.js keeps this page's
 * state when it's navigated away from, and Account would otherwise open with the notice again.
 */
export function LeftFamilyKept({ children }: { children: ReactNode }) {
  const [familyName, setFamilyName] = useState<string | null>(null);
  const router = useRouter();
  const titleId = useId();
  const dismiss = () => setFamilyName(null);
  return (
    <Show value={setFamilyName}>
      {children}
      {/* Closing goes home, the same place Done does. */}
      <Sheet
        open={familyName !== null}
        onClose={() => {
          dismiss();
          router.push("/");
        }}
        labelledBy={titleId}
      >
        <div className="grid gap-4 px-6 pt-6 pb-7">
          <h2 id={titleId} className="font-display text-[28px] leading-[1.1] break-words">
            You left the {familyName} family
          </h2>
          <p role="status" className="text-ink-soft">
            Someone joined while you were deciding, so the family wasn&apos;t deleted. It&apos;s
            still there for them.
          </p>
          <div className="flex justify-end">
            <Link href="/" onClick={dismiss} className={buttonClasses("primary")} data-autofocus>
              Done
            </Link>
          </div>
        </div>
      </Sheet>
    </Show>
  );
}
