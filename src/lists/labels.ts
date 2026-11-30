import type { MemberId } from "@/db/ids";
import { shortName } from "@/ui/gift";
import type { Person } from "./listView";

// The words list pages use for counts and people. Pure, so pages and tests share them.

/** "No wishes yet", "1 wish", "9 wishes". */
export function wishCount(n: number): string {
  if (n === 0) return "No wishes yet";
  return n === 1 ? "1 wish" : `${n} wishes`;
}

/**
 * The name the family calls someone by, for short lists of people: "Ruth Castellano" and "Grandma
 * Ruth" are both "Ruth". A one-word name stays whole.
 */
export function firstName(name: string): string {
  return shortName(name).trim().split(/\s+/)[0] || name;
}

/**
 * The longest first name the privacy note says, in characters: 24 of the widest letter fill one
 * caption line on a 390px phone, so the note keeps to its two lines there.
 */
const NOTE_NAME_CHARS = 24;

/**
 * A member's list's privacy note: "Ann can’t see any of the wrapping." A first name too long for
 * the note's two lines on a phone is "They", so the note never pushes the pile down.
 */
export function privacyNote(name: string): string {
  const first = firstName(name);
  const who = [...first].length <= NOTE_NAME_CHARS ? first : "They";
  return `${who} can’t see any of the wrapping.`;
}

/**
 * A member page's tab title: "Ann Lindqvist's list". Only for the giver's view of someone else's
 * list, where naming the owner tells the viewer nothing they can't already see. The owner's own
 * pages and the kid editor keep fixed titles.
 */
export function listTitle(name: string): string {
  return `${name}'s list`;
}

/** "Managed by Ann", "Managed by you and Ben", "Managed by Ann, Ben and Cal". */
export function managedBy(managers: Person[], viewerId: MemberId): string {
  const names = managers.map((m) => (m.id === viewerId ? "you" : m.displayName));
  // "you" reads best first.
  names.sort((a, b) => Number(b === "you") - Number(a === "you"));
  const list =
    names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
  return `Managed by ${list}`;
}

/** The shop a wish links to, as people say it: "lecreuset.com". Undefined if the URL won't parse. */
export function storeOf(url: string | null): string | undefined {
  if (url === null) return undefined;
  try {
    return new URL(url).hostname.replace(/^www\./, "") || undefined;
  } catch {
    return undefined;
  }
}
