/*
 * The /demo page's sample family: made up for the demo, no real people, no photos, no shop links.
 * Static data in the bundle; nothing here is read from or written to a database.
 */
import type { Cloth } from "@/ui/cloth/cloth";

export type PersonId = "pip" | "marigold" | "bramble" | "clementine";

export type DemoPerson = { id: PersonId; name: string; cloth: Cloth };

export const PEOPLE: Record<PersonId, DemoPerson> = {
  pip: { id: "pip", name: "Pip", cloth: { pattern: "shippo", dye: "ai" } },
  marigold: {
    id: "marigold",
    name: "Grandma Marigold",
    cloth: { pattern: "seigaiha", dye: "beni" },
  },
  bramble: { id: "bramble", name: "Uncle Bramble", cloth: { pattern: "uroko", dye: "matsu" } },
  clementine: {
    id: "clementine",
    name: "Aunt Clementine",
    cloth: { pattern: "kanoko", dye: "fuji" },
  },
};

/** The visitor plays Pip, the giver. */
export const YOU = "pip" satisfies PersonId;

/** The people whose lists the demo shows, and whose own view it can switch to. */
export const RECIPIENTS = ["marigold", "bramble"] as const satisfies readonly PersonId[];
export type RecipientId = (typeof RECIPIENTS)[number];

export type DemoWish = {
  id: string;
  owner: RecipientId;
  title: string;
  priceCents: number | null;
  priority: boolean;
  note: string | null;
};

export const WISHES: readonly DemoWish[] = [
  {
    id: "fox-teapot",
    owner: "marigold",
    title: "Teapot shaped like a sleeping fox",
    priceCents: 48_00,
    priority: true,
    note: "For the good shelf. The fox must be asleep, not just resting.",
  },
  {
    id: "long-socks",
    owner: "marigold",
    title: "Extra-long wool socks for very cold toes",
    priceCents: 22_00,
    priority: false,
    note: null,
  },
  {
    id: "lighthouse-puzzle",
    owner: "marigold",
    title: "1,000-piece puzzle of a lighthouse at dusk",
    priceCents: 30_00,
    priority: false,
    note: "No sky-only corners, please.",
  },
  {
    id: "porch-birdhouse",
    owner: "marigold",
    title: "Birdhouse with a tiny front porch",
    priceCents: 65_00,
    priority: false,
    note: null,
  },
  {
    id: "dragon-kite",
    owner: "bramble",
    title: "Stunt kite with a dragon tail",
    priceCents: 85_00,
    priority: true,
    note: "The tail should be at least as long as the dragon.",
  },
  {
    id: "pancake-book",
    owner: "bramble",
    title: "Cookbook: 101 Pancakes for Any Hour",
    priceCents: 28_00,
    priority: false,
    note: null,
  },
  {
    id: "cocoa-mug",
    owner: "bramble",
    title: "Mug that keeps cocoa warm for an hour",
    priceCents: 40_00,
    priority: false,
    note: null,
  },
  {
    id: "cat-hammock",
    owner: "bramble",
    title: "Hammock for two (and a cat)",
    priceCents: 120_00,
    priority: false,
    note: null,
  },
];

export function wishById(id: string): DemoWish | undefined {
  return WISHES.find((w) => w.id === id);
}
