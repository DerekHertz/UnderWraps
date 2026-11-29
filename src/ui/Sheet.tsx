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

// What Tab can reach. Hidden inputs (a form's ids) can't, and neither can disabled controls.
const FOCUSABLE =
  'a[href], button:not(:disabled), input:not([type="hidden"]):not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

/**
 * The controls Tab reaches inside `root`, in order. A control inside an inert or aria-hidden part
 * (a picture of something, like the new-wish sheet's preview bundle) matches FOCUSABLE but can't
 * take focus, so it is never the first or last stop.
 */
function tabStops(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (el) => !el.closest('[inert], [aria-hidden="true"]'),
  );
}

/**
 * A modal surface (src/ui/sheet.css). "dialog": a bottom sheet under 640px, a centred 480px dialog
 * above. "panel", the opened wish (DESIGN.md "Layout"): a bottom sheet on a phone, a 460px panel
 * from the right from 900px up; under reduced motion it simply appears.
 *
 * Built on <dialog>.showModal(), so the page behind is inert. Focus moves to the element marked
 * data-autofocus (or the first focusable), Tab wraps inside, and Esc or a tap on the scrim calls
 * onClose. Returning focus to the opener is the caller's job, since only it knows the opener.
 *
 * `busy` while the sheet's action is in flight: Esc and the scrim do nothing, and the dialog is
 * aria-busy, so the sheet that sent the action is still there to show what it did. If that leaves
 * nothing to focus (its buttons are disabled), focus rests on the dialog itself, and Tab keeps it
 * there instead of letting it fall out to the page.
 */
export function Sheet({
  open,
  onClose,
  busy = false,
  labelledBy,
  variant = "dialog",
  className,
  style,
  children,
}: {
  open: boolean;
  variant?: "dialog" | "panel";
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
      const first = dialog.querySelector<HTMLElement>("[data-autofocus]") ?? tabStops(dialog)[0];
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

  // Busy usually disables the control that had focus, and the browser drops focus to the page.
  // Catch it on the dialog.
  useEffect(() => {
    const dialog = ref.current;
    if (!busy || !dialog?.open) return;
    const active = document.activeElement;
    if (active && active !== dialog && dialog.contains(active) && active.matches(FOCUSABLE)) return;
    dialog.focus();
  }, [busy]);

  function trapTab(event: KeyboardEvent<HTMLDialogElement>) {
    if (event.key !== "Tab") return;
    const dialog = event.currentTarget;
    const items = tabStops(dialog);
    if (items.length === 0) {
      // Busy, with every control disabled: stay on the dialog.
      event.preventDefault();
      dialog.focus();
      return;
    }
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement;
    if (event.shiftKey && (active === first || active === dialog || !dialog.contains(active))) {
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
      // Somewhere for focus to rest when nothing inside can take it (while busy); not a Tab stop.
      tabIndex={-1}
      className={cx("sheet", variant === "panel" && "sheet-panel", className)}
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
