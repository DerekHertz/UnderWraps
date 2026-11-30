/**
 * A gift's name on the shopping list, linking to the shop. A wish with no link (#90) is just its
 * name: never an empty link. Shrinks to the room the price leaves and breaks a long word; a short
 * name is still a 44px target.
 */
export function EntryTitle({ title, url }: { title: string; url: string | null }) {
  if (!url) {
    return (
      <span className="inline-flex min-h-11 items-center font-semibold wrap-anywhere text-ink">
        {title}
      </span>
    );
  }
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex min-h-11 min-w-11 items-center font-semibold wrap-anywhere text-ink underline-offset-3 hover:underline"
    >
      {title}
    </a>
  );
}
