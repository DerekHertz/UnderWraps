"use client";

import {
  useEffect,
  useLayoutEffect,
  useRef,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { cx } from "./cx";

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * A modal surface: a bottom sheet under 640px, a centred 480px dialog above (src/ui/sheet.css).
 *
 * Built on <dialog>.showModal(), so the page behind is inert. Focus moves to the element marked
 * data-autofocus (or the first focusable), Tab wraps inside, and Esc or a tap on the scrim calls
 * onClose. Returning focus to the opener is the caller's job, since only it knows the opener.
 *
 * `busy` while the sheet's action is in flight: Esc and the scrim do nothing, and the dialog is
 * aria-busy, so the sheet that sent the action is still there to show what it did.
 */
export function Sheet({
  open,
  onClose,
  busy = false,
  labelledBy,
  className,
  style,
  children,
}: {
  open: boolean;
  onClose: () => void;
  busy?: boolean;
  labelledBy: string;
  className?: string;
  style?: CSSProperties;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      const first =
        dialog.querySelector<HTMLElement>("[data-autofocus]") ??
        dialog.querySelector<HTMLElement>(FOCUSABLE);
      first?.focus();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  // With Cache Components, navigating away hides this page in React's <Activity> instead of
  // unmounting it, and its DOM stays in the document. An open modal <dialog> left there would keep
  // the next page inert, so close it whenever the page is hidden or unmounted; the effect above
  // reopens it if the page comes back still open.
  useLayoutEffect(() => {
    const dialog = ref.current;
    return () => {
      if (dialog?.open) dialog.close();
    };
  }, []);

  function trapTab(event: KeyboardEvent<HTMLDialogElement>) {
    if (event.key !== "Tab") return;
    const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(FOCUSABLE));
    if (items.length === 0) return;
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement;
    if (event.shiftKey && (active === first || !event.currentTarget.contains(active))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  }

  return (
    <dialog
      ref={ref}
      aria-labelledby={labelledBy}
      aria-busy={busy || undefined}
      className={cx("sheet", className)}
      style={style}
      onCancel={(event) => {
        // Esc: keep React in charge of open/closed.
        event.preventDefault();
        if (!busy) onClose();
      }}
      onClick={(event) => {
        // A click on the dialog element itself (not its content) is a click on the scrim.
        if (event.target === event.currentTarget && !busy) onClose();
      }}
      onKeyDown={trapTab}
    >
      {open && children}
    </dialog>
  );
}
