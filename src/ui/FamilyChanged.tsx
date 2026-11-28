/**
 * Shown at the top of a leave or remove sheet after the server answered "retry": nothing happened,
 * and the page (so the sheet below) has been re-rendered with the family as it is now.
 */
export function FamilyChanged() {
  return (
    <p
      role="status"
      className="rounded-control border-2 border-line px-3 py-2 text-label font-bold"
    >
      The family changed while you were deciding, so nothing happened. Here&apos;s how things stand
      now.
    </p>
  );
}
