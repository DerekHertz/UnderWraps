import type { MemberId } from "@/db/ids";
import { shortName } from "@/ui/gift";
import type { Person } from "./listView";

export function wishCount(n: number): string {
  if (n === 0) return "No wishes yet";
  return n === 1 ? "1 wish" : `${n} wishes`;
}

export function firstName(name: string): string {
  return shortName(name).trim().split(/\s+/)[0] || name;
}

const NOTE_NAME_CHARS = 24;

export function privacyNote(name: string): string {
  const first = firstName(name);
  const who = [...first].length <= NOTE_NAME_CHARS ? first : "They";
  return `${who} can’t see any of the wrapping.`;
}

/** Only for a giver's view of someone else's list; the owner's own pages keep fixed titles. */
export function listTitle(name: string): string {
  return `${name}'s list`;
}

export function managedBy(managers: Person[], viewerId: MemberId): string {
  const names = managers.map((m) => (m.id === viewerId ? "you" : m.displayName));
  names.sort((a, b) => Number(b === "you") - Number(a === "you"));
  const list =
    names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
  return `Managed by ${list}`;
}

export function storeOf(url: string | null): string | undefined {
  if (url === null) return undefined;
  try {
    return new URL(url).hostname.replace(/^www\./, "") || undefined;
  } catch {
    return undefined;
  }
}
