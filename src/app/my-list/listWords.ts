import type { Kid } from "@/kids/store";

/** What the list editor calls the list: the signed-in member's own, or a kid's they manage. */
export type ListWords = {
  heading: string;
  /** Under the heading, after the count: "7 wishes, wrapped in your cloth." */
  cloth: string;
  /** Beside the pile. */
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
      cloth: "wrapped in your cloth.",
      lead: "Who’s getting what stays under wraps, even from you. That’s the fun part.",
      whose: "my",
      listLabel: "My wishes",
      emptyTitle: "Nothing on your list yet",
      emptyBody: "Paste a link to something you'd love. Your family will see it wrapped up.",
    };
  }
  const whose = `${kid.displayName}'s`;
  return {
    heading: `${whose} list`,
    cloth: `wrapped in ${whose} cloth.`,
    lead: `You keep this list for ${kid.displayName}. The family sees each wish wrapped up.`,
    whose,
    listLabel: `${whose} wishes`,
    emptyTitle: `Nothing on ${whose} list yet`,
    emptyBody: `Paste a link to something ${kid.displayName} would love.`,
  };
}
