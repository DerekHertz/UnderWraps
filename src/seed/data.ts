// The demo family. Every name, email and wish here is invented: the Marigolds do not exist, their
// addresses are on example.com (reserved by RFC 2606, so nothing can be delivered there) and every
// product link is an example.com placeholder. Wishes are written the way the editor's form
// delivers them (raw strings), so seeding runs them through the same `itemInput` the app does.

import type { FamilyId } from "@/db/ids";

export const DEMO_FAMILY_NAME = "Marigold";
/**
 * The demo family's id, reserved for the seed: the UUIDv5 (RFC 9562) of
 * "https://github.com/DerekHertz/gift-app/seed/demo-family" in the URL namespace. The app's families
 * get version-4 ids from `gen_random_uuid()`, and a v5 id differs from every v4 id in its version
 * digit, so no family the app creates can ever have this id.
 */
export const DEMO_FAMILY_ID = "5511d0f1-e129-5521-b3bc-5b35fb305a6d" as FamilyId;
export const DEMO_EMAIL_DOMAIN = "example.com";

export type DemoWish = { title: string; slug: string; price: string; note?: string };

export type DemoAdult = { name: string; email: string; wishes: DemoWish[] };
export type DemoKid = { name: string; manager: string; wishes: DemoWish[] };

/** First adult creates the family (and so owns its invite link); the rest join through it. */
export const DEMO_ADULTS: DemoAdult[] = [
  {
    name: "Opal Marigold",
    email: `opal.marigold@${DEMO_EMAIL_DOMAIN}`,
    wishes: [
      { title: "Pour-over coffee kit", slug: "pour-over-coffee-kit", price: "34" },
      { title: "Wool hiking socks", slug: "wool-hiking-socks", price: "26" },
      {
        title: "Songbirds jigsaw puzzle",
        slug: "songbirds-jigsaw-puzzle",
        price: "",
        note: "1000 pieces, please",
      },
    ],
  },
  {
    name: "Basil Marigold",
    email: `basil.marigold@${DEMO_EMAIL_DOMAIN}`,
    wishes: [
      { title: "Cast-iron skillet", slug: "cast-iron-skillet", price: "42.50" },
      { title: "Garden kneeler", slug: "garden-kneeler", price: "29" },
      { title: "Pocket field guide to birds", slug: "pocket-bird-guide", price: "18.99" },
    ],
  },
  {
    name: "Juniper Marigold",
    email: `juniper.marigold@${DEMO_EMAIL_DOMAIN}`,
    wishes: [
      { title: "Sketchbook set", slug: "sketchbook-set", price: "22" },
      { title: "Insulated travel mug", slug: "insulated-travel-mug", price: "27.50" },
    ],
  },
  {
    name: "Hazel Marigold",
    email: `hazel.marigold@${DEMO_EMAIL_DOMAIN}`,
    wishes: [
      { title: "Linen apron", slug: "linen-apron", price: "38" },
      { title: "Beeswax candle trio", slug: "beeswax-candle-trio", price: "24", note: "unscented" },
      { title: "Seed-starting tray", slug: "seed-starting-tray", price: "15" },
    ],
  },
  {
    name: "Rowan Marigold",
    email: `rowan.marigold@${DEMO_EMAIL_DOMAIN}`,
    wishes: [
      { title: "Trail running cap", slug: "trail-running-cap", price: "32" },
      { title: "Portable speaker", slug: "portable-speaker", price: "59" },
    ],
  },
  {
    name: "Clementine Marigold",
    email: `clementine.marigold@${DEMO_EMAIL_DOMAIN}`,
    wishes: [
      { title: "Hand-bound notebook", slug: "hand-bound-notebook", price: "21" },
      { title: "Citrus zester", slug: "citrus-zester", price: "12.75" },
    ],
  },
];

/** Each kid has a manager (an adult above, by name), which the database requires. */
export const DEMO_KIDS: DemoKid[] = [
  {
    name: "Pip",
    manager: "Opal Marigold",
    wishes: [
      { title: "Wooden treehouse blocks", slug: "treehouse-blocks", price: "45" },
      { title: "Watercolor paint set", slug: "watercolor-paint-set", price: "22" },
      { title: "Glow-in-the-dark kite", slug: "glow-kite", price: "18" },
    ],
  },
  {
    name: "Wren",
    manager: "Basil Marigold",
    wishes: [
      { title: "Beginner bird-watching binoculars", slug: "kids-binoculars", price: "30" },
      { title: "Chapter-book box set", slug: "chapter-book-box-set", price: "36" },
    ],
  },
  {
    name: "Fig",
    manager: "Juniper Marigold",
    wishes: [
      { title: "Dinosaur floor puzzle", slug: "dinosaur-floor-puzzle", price: "19" },
      {
        title: "Rain boots, size 11",
        slug: "rain-boots",
        price: "28",
        note: "yellow if they have it",
      },
    ],
  },
];

/**
 * Who is getting what: the claimer, the owner whose list it is, and the wish. Never an owner's own
 * wish. Opal's list carries claims too, which Opal herself never sees: sign in as her to check.
 */
export const DEMO_CLAIMS: { claimer: string; owner: string; wish: string }[] = [
  { claimer: "Basil Marigold", owner: "Opal Marigold", wish: "Pour-over coffee kit" },
  { claimer: "Hazel Marigold", owner: "Opal Marigold", wish: "Wool hiking socks" },
  { claimer: "Opal Marigold", owner: "Basil Marigold", wish: "Cast-iron skillet" },
  { claimer: "Rowan Marigold", owner: "Basil Marigold", wish: "Garden kneeler" },
  { claimer: "Clementine Marigold", owner: "Hazel Marigold", wish: "Linen apron" },
  { claimer: "Juniper Marigold", owner: "Pip", wish: "Watercolor paint set" },
  { claimer: "Opal Marigold", owner: "Pip", wish: "Wooden treehouse blocks" },
  { claimer: "Basil Marigold", owner: "Fig", wish: "Dinosaur floor puzzle" },
];

export function demoProductUrl(slug: string): string {
  return `https://example.com/gifts/${slug}`;
}
