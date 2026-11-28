import type { Kid } from "@/kids/store";

/** What the list editor calls the list: the signed-in member's own, or a kid's they manage. */
export type ListWords = {
  heading: string;
  lead: string;
  /** "my" / "Robin's", as in "Add to my list". */
  whose: string;
  listLabel: string;
  emptyTitle: string;
  emptyBody: string;
};

export function listWords(kid?: Kid): ListWords {
  if (!kid) {
    return {
      heading: "My list",
      lead: "Whatever your family picks stays a surprise, even from you.",
      whose: "my",
      listLabel: "My wishes",
      emptyTitle: "Time to make a wish",
      emptyBody: "Paste a link to something you'd love. Your family will see it wrapped up.",
    };
  }
  const whose = `${kid.displayName}'s`;
  return {
    heading: `${whose} list`,
    lead: `You keep this list for ${kid.displayName}. The family sees each wish wrapped up.`,
    whose,
    listLabel: `${whose} wishes`,
    emptyTitle: `Time to make a wish for ${kid.displayName}`,
    emptyBody: `Paste a link to something ${kid.displayName} would love.`,
  };
}
