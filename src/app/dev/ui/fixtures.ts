/*
 * Fake data for the /dev gallery: the made-up Whitfield family from the mockups (no real people).
 * You're signed in as Jordan, looking at Aunt Dee's list.
 */
import { claimedBy, CLAIMED_BY_ME, OPEN, type MemberViewer } from "@/ui/claim";
import type { SeasonalOccasions } from "@/ui/season/season";
import type { GiftDisplay } from "@/ui/WrappedTile";

export const VIEWER = { name: "Jordan", initial: "J" };
export const OWNER_NAME = "Aunt Dee";

export const OCCASIONS: SeasonalOccasions = {
  xmas: { name: "Christmas 2026", when: "Friday, Dec 25 · 31 days" },
  off: { name: "Maya turns 9", when: "Wednesday, Feb 3 · 71 days" },
};

export type DemoWish = { item: GiftDisplay; viewer: MemberViewer };

const url = (store: string) => `https://${store}/`;

export const DEE_WISHES: DemoWish[] = [
  {
    item: {
      id: "d1",
      title: "Le Creuset 2 qt saucepan, Marseille blue",
      store: "lecreuset.com",
      priceCents: 210_00,
      note: "The small one! Mine finally chipped.",
      url: url("lecreuset.com"),
    },
    viewer: CLAIMED_BY_ME,
  },
  {
    item: {
      id: "d2",
      title: "Hario V60 pour-over starter kit",
      store: "hario-usa.com",
      priceCents: 34_00,
      url: url("hario-usa.com"),
    },
    viewer: OPEN,
  },
  {
    item: {
      id: "d3",
      title: "Persuasion, Penguin Clothbound Classics",
      store: "bookshop.org",
      priceCents: 22_00,
      note: "Collecting the whole set, slowly.",
      url: url("bookshop.org"),
    },
    viewer: claimedBy("Grandma Ruth"),
  },
  {
    item: {
      id: "d4",
      title: "Merino hiking socks, women's M",
      store: "darntough.com",
      priceCents: 26_00,
      note: "Any color but grey",
      url: url("darntough.com"),
    },
    viewer: OPEN,
  },
  {
    item: {
      id: "d5",
      title: "Squirrel-proof bird feeder",
      store: "duncraft.com",
      priceCents: 65_00,
      url: url("duncraft.com"),
    },
    viewer: claimedBy("Uncle Marcus"),
  },
  {
    item: {
      id: "d6",
      title: "Sourdough class at Hearth & Crumb",
      store: "hearthandcrumb.com",
      priceCents: 95_00,
      note: "Saturday mornings work best for me.",
      url: url("hearthandcrumb.com"),
    },
    viewer: OPEN,
  },
  {
    item: {
      id: "d7",
      title: "Muji 0.38 gel pens, black, 10 pack",
      store: "muji.us",
      priceCents: 14_00,
      url: url("muji.us"),
    },
    viewer: OPEN,
  },
  {
    item: {
      id: "d8",
      title: "Songbirds jigsaw puzzle, 1000 pc",
      store: "pomegranate.com",
      priceCents: 28_00,
      url: url("pomegranate.com"),
    },
    viewer: CLAIMED_BY_ME,
  },
  {
    item: {
      id: "d9",
      title: "Silk pillowcase, queen, sage",
      store: "quince.com",
      priceCents: 45_00,
      url: url("quince.com"),
    },
    viewer: OPEN,
  },
];

/** Jordan's own wishes: what the owner view of a tile shows. */
export const MY_WISHES: GiftDisplay[] = [
  {
    id: "j1",
    title: "Patagonia Better Sweater, men's M, navy",
    store: "patagonia.com",
    priceCents: 139_00,
    note: "Quarter-zip, not the full zip.",
    url: url("patagonia.com"),
  },
  {
    id: "j2",
    title: "AeroPress Go travel coffee press",
    store: "aeropress.com",
    priceCents: 39_95,
    url: url("aeropress.com"),
  },
  {
    id: "j3",
    title: "Lodge 12 in cast iron skillet",
    store: "lodgecastiron.com",
    priceCents: 34_00,
    note: "Pre-seasoned is fine.",
    url: url("lodgecastiron.com"),
  },
  {
    id: "j4",
    title: "Field Notes, original kraft 3 pack",
    store: "fieldnotesbrand.com",
    priceCents: 14_95,
    url: url("fieldnotesbrand.com"),
  },
];
