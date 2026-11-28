import type { ReactNode } from "react";
import { cx } from "./cx";
import { clothClass, type Cloth } from "./gift";

/**
 * A quiet, friendly empty state: an untied cloth laid flat, a heading and one line, plus an optional
 * action. Used for "Nothing on your list yet", "{Name} hasn't added anything yet" and errors.
 */
export function EmptyState({
  title,
  children,
  action,
  cloth = "wave",
  headingLevel = 2,
  className,
}: {
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  cloth?: Cloth;
  headingLevel?: 2 | 3;
  className?: string;
}) {
  const Heading = headingLevel === 2 ? "h2" : "h3";
  return (
    <div
      className={cx(
        "flex flex-col items-center gap-3 rounded-panel border-2 border-dashed border-line px-6 py-8 text-center",
        className,
      )}
    >
      <span
        aria-hidden="true"
        className={cx(
          clothClass(cloth),
          "mb-1 block size-16 rotate-45 rounded-control opacity-90 shadow-panel [background:var(--cloth)]",
        )}
      />
      <Heading className="font-display text-section">{title}</Heading>
      {children && <p className="max-w-[40ch] text-ink-soft">{children}</p>}
      {action && <div className="mt-1">{action}</div>}
    </div>
  );
}
