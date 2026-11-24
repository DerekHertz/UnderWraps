// Fake family used by every mockup direction. Realistic on purpose: no lorem ipsum.
export const APP_NAME = "gift-app";

export const family = {
  name: "Whitfield",
  inviteUrl: "gift-app.family/join/7hQ2pk9X",
  invitedBy: "Priya",
};

// The signed-in viewer is Jordan. Maya and Theo are Jordan's kids (managed profiles).
// `claimed` is only ever shown for people who are not the viewer.
export const members = [
  { id: "jordan", name: "Jordan", me: true, items: 7 },
  { id: "maya", name: "Maya", kid: true, mine: true, items: 9, claimed: 4 },
  { id: "theo", name: "Theo", kid: true, mine: true, items: 6, claimed: 6 },
  { id: "priya", name: "Priya", items: 8, claimed: 3 },
  { id: "ruth", name: "Grandma Ruth", items: 4, claimed: 1 },
  { id: "walt", name: "Grandpa Walt", items: 0, claimed: 0 },
  { id: "dee", name: "Aunt Dee", items: 9, claimed: 4 },
  { id: "marcus", name: "Uncle Marcus", items: 5, claimed: 5 },
  { id: "nia", name: "Nia", kid: true, items: 10, claimed: 2, managedBy: "Aunt Dee" },
  { id: "jonah", name: "Jonah", kid: true, items: 8, claimed: 7, managedBy: "Uncle Marcus" },
  { id: "sofia", name: "Sofia", items: 6, claimed: 0 },
  { id: "ben", name: "Ben", items: 3, claimed: 3 },
  { id: "lou", name: "Auntie Lou", items: 2, claimed: 1 },
  { id: "elliot", name: "Elliot", items: 7, claimed: 2 },
];

// Aunt Dee's list, as Jordan sees it. claim: null | "me" | "<claimer name>"
export const deeItems = [
  { id: "d1", title: "Le Creuset 2 qt saucepan, Marseille blue", store: "lecreuset.com", price: 210, note: "The small one! Mine finally chipped.", claim: "me" },
  { id: "d2", title: "Hario V60 pour-over starter kit", store: "hario-usa.com", price: 34, note: "", claim: null },
  { id: "d3", title: "Persuasion, Penguin Clothbound Classics", store: "bookshop.org", price: 22, note: "Collecting the whole set, slowly.", claim: "Grandma Ruth" },
  { id: "d4", title: "Merino hiking socks, women's M", store: "darntough.com", price: 26, note: "Any color but grey", claim: null },
  { id: "d5", title: "Squirrel-proof bird feeder", store: "duncraft.com", price: 65, note: "", claim: "Uncle Marcus" },
  { id: "d6", title: "Sourdough class at Hearth & Crumb", store: "hearthandcrumb.com", price: 95, note: "Saturday mornings work best for me.", claim: null },
  { id: "d7", title: "Muji 0.38 gel pens, black, 10 pack", store: "muji.us", price: 14, note: "", claim: null },
  { id: "d8", title: "Charley Harper birds puzzle, 1000 pc", store: "pomegranate.com", price: 28, note: "", claim: "me" },
  { id: "d9", title: "Silk pillowcase, queen, sage", store: "quince.com", price: 45, note: "", claim: null },
];

// Jordan's own list. Owner view: no claim info exists in this data at all.
export const myItems = [
  { id: "j1", title: "Patagonia Better Sweater, men's M, navy", store: "patagonia.com", price: 139, note: "Quarter-zip, not the full zip." },
  { id: "j2", title: "AeroPress Go travel coffee press", store: "aeropress.com", price: 39.95, note: "" },
  { id: "j3", title: "Lodge 12 in cast iron skillet", store: "lodgecastiron.com", price: 34, note: "Pre-seasoned is fine." },
  { id: "j4", title: "Field Notes, original kraft 3 pack", store: "fieldnotesbrand.com", price: 14.95, note: "" },
  { id: "j5", title: "Lezyne Strip Drive rear bike light", store: "rei.com", price: 34.99, note: "For the commute, my old one died." },
  { id: "j6", title: "Sapiens: A Graphic History, vol. 3", store: "bookshop.org", price: 26, note: "" },
  { id: "j7", title: "Meater Plus wireless meat thermometer", store: "meater.com", price: 99, note: "Big ask, totally fine to skip." },
];

export const draftItem = {
  url: "https://www.rei.com/product/218439/hydro-flask-32-oz-wide-mouth-water-bottle",
  title: "Hydro Flask 32 oz wide mouth bottle",
  price: "44.95",
  note: "Agave or Indigo, not black please.",
};

export const usd = (n) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: Number.isInteger(n) ? 0 : 2 }).format(n);

export const initials = (name) =>
  name.replace(/^(Grandma|Grandpa|Aunt|Auntie|Uncle)\s+/, "").slice(0, 1).toUpperCase();

export const shortName = (name) => name.replace(/^(Grandma|Grandpa|Aunt|Auntie|Uncle)\s+/, "");

export const esc = (s) =>
  String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// Deterministic pick by id, like the real WrappedTile will do.
export const pick = (id, arr) => {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return arr[h % arr.length];
};

export const giftAttrs = (item) =>
  `data-gift data-title="${esc(item.title)}" data-price="${esc(usd(item.price))}" data-store="${esc(item.store)}" data-note="${esc(item.note || "")}" data-claim="${esc(item.claim || "")}"`;

export const giftLabel = (owner, item) => {
  const claim = item.claim === "me" ? ", claimed by you" : item.claim ? `, claimed by ${item.claim}` : "";
  return `Gift from ${owner}'s list: ${item.title}, ${usd(item.price)}${claim}`;
};
