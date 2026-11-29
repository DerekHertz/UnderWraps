/*
 * Fake data for the /dev gallery: the made-up Castellano family of mockups/under-wraps-r2 (no real
 * people), so the gallery's screens line up with the mockups side by side. You're signed in as Maya,
 * looking at Ruth's list and your own. Photos are the mockups' placeholders, served by /dev/img.
 */
import type { GiverWish } from "@/ui/bundle/GiverBundle";
import type { OwnerWish } from "@/ui/bundle/OwnerBundle";
import { claimedBy, claimedByMe, type Claim, type GroupPerson } from "@/ui/claim";
import type { Cloth } from "@/ui/cloth/cloth";

type Person = { name: string; cloth: Cloth };

export const PEOPLE = {
  maya: { name: "Maya Castellano", cloth: { pattern: "shippo", dye: "ai" } },
  ruth: { name: "Ruth Castellano", cloth: { pattern: "seigaiha", dye: "beni" } },
  marcus: { name: "Marcus Ortiz", cloth: { pattern: "uroko", dye: "matsu" } },
  priya: { name: "Priya Shah", cloth: { pattern: "kanoko", dye: "fuji" } },
  daniel: { name: "Daniel Castellano", cloth: { pattern: "shima", dye: "karashi" } },
  elena: { name: "Elena Ortiz", cloth: { pattern: "shippo", dye: "azuki" } },
} satisfies Record<string, Person>;

/** The brand bar's viewer: Maya. `clothKey` is a stand-in id; her cloth here is PEOPLE.maya's. */
export const VIEWER = { name: PEOPLE.maya.name, clothKey: "maya" };
export const OWNER = PEOPLE.ruth;

const img = (name: string) => `/dev/img/${name}.jpg`;
const wish = (w: Omit<GiverWish, "priority" | "note"> & Partial<GiverWish>): GiverWish => ({
  priority: false,
  note: null,
  ...w,
});

/** `people`: who is in a group gift Maya is in, for its opened wish's group block. */
export type DemoWish = { wish: GiverWish; claim: Claim; claimer?: Person; people?: GroupPerson[] };

/** Ruth's list as Maya sees it: open, chip-in, claimed and bought (mockup giver.html). */
export const RUTH_WISHES: DemoWish[] = [
  {
    wish: wish({
      id: "oven",
      title: "Le Creuset Round Dutch Oven, 5.5 qt",
      priceCents: 420_00,
      imageUrl: img("dutch-oven"),
      priority: true,
      url: "https://www.lecreuset.com/",
      store: "lecreuset.com",
      note: "Sea Salt if they have it. Mine finally chipped.",
    }),
    claim: claimedByMe({
      group: {
        open: true,
        count: 3,
        imIn: true,
        names: ["Maya Castellano", "Daniel Castellano", "Elena Ortiz"],
      },
    }).claim,
    claimer: PEOPLE.maya,
    people: [
      { ...PEOPLE.maya, you: true },
      { ...PEOPLE.daniel, you: false },
      { ...PEOPLE.elena, you: false },
    ],
  },
  {
    wish: wish({
      id: "kettle",
      title: "Fellow Stagg EKG Kettle",
      priceCents: 165_00,
      imageUrl: img("kettle"),
      url: "https://fellowproducts.com/",
      store: "fellowproducts.com",
    }),
    claim: { status: "open" },
  },
  {
    wish: wish({
      id: "kindle",
      title: "Kindle Paperwhite Signature, 32 GB",
      priceCents: 189_99,
      imageUrl: img("ereader"),
      url: "https://www.amazon.com/",
      store: "amazon.com",
    }),
    claim: claimedBy(PEOPLE.marcus.name).claim,
    claimer: PEOPLE.marcus,
  },
  {
    wish: wish({
      id: "throw",
      title: "Barefoot Dreams CozyChic Throw",
      priceCents: 147_00,
      imageUrl: img("throw"),
      url: "https://www.barefootdreams.com/",
      store: "barefootdreams.com",
    }),
    claim: claimedByMe({ bought: true }).claim,
    claimer: PEOPLE.maya,
  },
  {
    wish: wish({
      id: "candle",
      title: "Boy Smells Hinoki Fantôme Candle",
      priceCents: 38_00,
      imageUrl: img("candle"),
      url: "https://boysmells.com/",
      store: "boysmells.com",
    }),
    claim: { status: "open" },
  },
  {
    wish: wish({
      id: "book",
      title: "Penguin Clothbound Classics, set of four",
      priceCents: 96_00,
      imageUrl: img("book"),
      url: "https://bookshop.org/",
      store: "bookshop.org",
    }),
    claim: claimedBy(PEOPLE.priya.name, { bought: true }).claim,
    claimer: PEOPLE.priya,
  },
  {
    wish: wish({
      id: "balm",
      title: "Aesop Resurrection Hand Balm",
      priceCents: 33_00,
      imageUrl: img("hand-balm"),
      url: "https://www.aesop.com/",
      store: "aesop.com",
    }),
    claim: { status: "open" },
  },
];

/** Maya's own list (mockup owner.html). */
export const MY_WISHES: (OwnerWish & { url: string; note: string | null })[] = [
  ["sweater", "Everlane Alpaca Crew, Oat", 128_00, true],
  ["robe", "Parachute Classic Turkish Cotton Robe", 109_00],
  ["earbuds", "Sony LinkBuds S", 148_00],
  ["planner", "Hobonichi Techo Cousin, 2027", 62_00],
  ["mug", "East Fork Mug, Eggshell", 44_00],
  ["herb-garden", "Windowsill herb planter set", 56_00],
  ["seeds", "Floret seed collection, cut flowers", 39_00],
].map(([id, title, priceCents, priority]) => ({
  id: id as string,
  title: title as string,
  priceCents: priceCents as number,
  imageUrl: img(id as string),
  priority: Boolean(priority),
  url: "https://shop.example.test/",
  note: null,
}));

/** The brand bar's destinations, pointed at the gallery's own examples. */
export const DEV_HREFS = {
  family: "/dev/ui/list",
  "my-list": "/dev/ui/owner",
  shopping: "/dev/ui#bundles",
  account: "/dev/ui#primitives",
};
