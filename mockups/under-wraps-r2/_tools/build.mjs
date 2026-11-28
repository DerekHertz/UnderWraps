// Builds the Under Wraps r2 mockup pages as static, self-contained HTML.
// Usage: node mockups/under-wraps-r2/_tools/build.mjs
import { writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  BODY_PATH,
  DYES,
  bundle,
  bundleGlyph,
  clothCss,
  defs,
  defsInner,
  knot,
  knotParts,
} from "./cloth.mjs";
import { css } from "./css.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const IMG = "_shared/img";

// ---------- fake family ----------
const P = {
  maya: { name: "Maya Castellano", short: "Maya", cloth: ["shippo", "ai"] },
  ruth: { name: "Ruth Castellano", short: "Ruth", cloth: ["seigaiha", "beni"] },
  daniel: { name: "Daniel Castellano", short: "Daniel", cloth: ["shima", "karashi"] },
  tom: { name: "Tom Castellano", short: "Tom", cloth: ["tatewaku", "sumi"] },
  priya: { name: "Priya Shah", short: "Priya", cloth: ["kanoko", "fuji"] },
  sam: { name: "Sam Shah", short: "Sam", cloth: ["ichimatsu", "nando"] },
  elena: { name: "Elena Ortiz", short: "Elena", cloth: ["shippo", "azuki"] },
  marcus: { name: "Marcus Ortiz", short: "Marcus", cloth: ["uroko", "matsu"] },
  arjun: { name: "Arjun Shah", short: "Arjun", cloth: ["kanoko", "kaki"] },
  leo: { name: "Leo", short: "Leo", cloth: ["kanoko", "matsu"] },
  nora: { name: "Nora", short: "Nora", cloth: ["seigaiha", "fuji"] },
};
const cl = (c) => `cloth-${c[0]}-${c[1]}`;
const dye = (c) => DYES[c[1]].bg;

const I = (d, extra = "") =>
  `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"${extra}>${d}</svg>`;
const icon = {
  family: I(
    `<circle cx="9" cy="8" r="3.2"/><path d="M3 19c.5-3.5 2.800-5.200 6-5.200s5.500 1.700 6 5.200"/><circle cx="17" cy="9.500" r="2.400"/><path d="M17.500 14.200c2 .3 3.300 1.700 3.700 4.300"/>`,
  ),
  list: I(
    `<path d="M9 6.500h11M9 12h11M9 17.500h11"/><circle cx="4.700" cy="6.500" r=".9"/><circle cx="4.700" cy="12" r=".9"/><circle cx="4.700" cy="17.500" r=".9"/>`,
  ),
  bag: I(`<path d="M5 8.500h14l-1 11.500H6Z"/><path d="M9 8.500V7a3 3 0 0 1 6 0v1.500"/>`),
  user: I(
    `<circle cx="12" cy="8.500" r="3.600"/><path d="M4.800 20c.8-4 3.500-6 7.200-6s6.400 2 7.200 6"/>`,
  ),
  back: I(`<path d="m14.500 5.500-6.500 6.500 6.500 6.500"/>`),
  go: I(`<path d="m9.500 5.500 6.500 6.500-6.500 6.500"/>`),
  check: I(`<path d="m5 12.500 4.500 4.500L19 7.500"/>`),
  star: I(
    `<path d="m12 3.500 2.600 5.300 5.900.8-4.300 4.100 1 5.800-5.200-2.800-5.200 2.800 1-5.800-4.300-4.100 5.900-.8Z"/>`,
  ),
  lock: I(
    `<rect x="5" y="10.500" width="14" height="9.500" rx="2"/><path d="M8.500 10.500V8a3.500 3.500 0 0 1 7 0v2.500"/>`,
  ),
  x: I(`<path d="m6 6 12 12M18 6 6 18"/>`),
  out: I(`<path d="M10 6H6v12h12v-4M13 5h6v6M19 5l-8 8"/>`),
  plus: I(`<path d="M12 5v14M5 12h14"/>`),
};
for (const k in icon) icon[k] = icon[k].replace(/(\d)00(?=[ \-"a-zA-Z])/g, "$1");

// ---------- shell ----------
const NAV = [
  ["Family", "home.html", icon.family],
  ["My list", "owner.html", icon.list],
  ["Shopping", "#", icon.bag],
  ["Account", "#", icon.user],
];
const bar = (active) => `
    <div class="bar">
      <a class="brand" href="home.html">${bundleGlyph("mark")}<b>Under Wraps</b></a>
      <nav class="nav" aria-label="Main">${NAV.slice(0, 3)
        .map(([l, h]) => `<a href="${h}"${l === active ? ' aria-current="page"' : ""}>${l}</a>`)
        .join("")}</nav>
      <span class="days">27 days to Christmas</span>
      <a class="me" href="#" aria-label="Your account">${bundle(...P.maya.cloth)}</a>
    </div>`;
const tabs = (active) =>
  `<nav class="tabs" aria-label="Main">${NAV.map(
    ([l, h, i]) =>
      `<a href="${h}"${l === active ? ' aria-current="page"' : ""}>${i}<span>${l}</span></a>`,
  ).join("")}</nav>`;

function doc({ title, body, script = "" }) {
  const used = new Set([...body.matchAll(/(?:cloth-|#c-)([a-z]+-[a-z]+)/g)].map((m) => m[1]));
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title} · Under Wraps</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Albert+Sans:wght@400;500;600;700&family=Kaisei+Opti:wght@500;700&display=swap" rel="stylesheet">
<style>${css}
${clothCss(1, used)}</style>
</head>
<body>
${defs(1, used)}
${body}
${script ? `<script>${script}</script>` : ""}
</body>
</html>
`;
}

// ---------- components ----------
const pbundle = (p, cls = "bundle") => bundle(...p.cloth, cls);

function wish(w, owner, verb = "Untie to see details") {
  // state: open | group | claimed | bought. `by` is the claimer; cloth follows them.
  const by = w.by ? P[w.by] : null;
  const cloth = w.state === "open" ? owner.cloth : by.cloth;
  const mine = w.by === "maya";
  const who = mine ? "Yours" : by?.short;
  const label =
    w.state === "group"
      ? `${mine ? "You" : by.short} + ${w.others} chipping in`
      : w.state === "claimed"
        ? mine
          ? "Yours"
          : `${who} has it`
        : w.state === "bought"
          ? `${who} · bought`
          : "";
  const aria =
    owner === P.maya
      ? `${w.title}, ${w.price}. ${verb}.`
      : `${w.title}, ${w.price}. ${label || "Open"}. ${verb}.`;
  const win =
    w.state === "bought"
      ? `<span class="win closed"><span class="creases"></span><img class="peek" src="${IMG}/${w.img}.jpg" alt=""></span>`
      : `<span class="win"><img src="${IMG}/${w.img}.jpg" alt="">${
          w.state === "open"
            ? ""
            : `<span class="flaps"><i class="flap l ${cl(cloth)}"></i><i class="flap r ${cl(cloth)}"></i></span>`
        }</span>`;
  return `
      <li class="wish is-${w.state}" data-state="${w.state === "open" ? "open" : "taken"}">
        <button class="wrap ${cl(cloth)}" aria-label="${aria}" data-open="${w.id}">
          ${knot(...cloth)}
          ${win}
          ${label ? `<span class="lab${mine ? " mine" : ""}">${w.state === "bought" ? icon.check : ""}${label}</span>` : ""}
        </button>
        <h2 class="wt">${w.title}</h2>
        <p class="meta"><span class="price num">${w.price}</span>${w.top ? `<span class="topwish">${icon.star}Top wish</span>` : ""}</p>
      </li>`;
}

const RUTH = [
  {
    id: "oven",
    img: "dutch-oven",
    title: "Le Creuset Round Dutch Oven, 5.5 qt",
    price: "$420",
    top: 1,
    state: "group",
    by: "maya",
    others: 2,
  },
  { id: "kettle", img: "kettle", title: "Fellow Stagg EKG Kettle", price: "$165", state: "open" },
  {
    id: "kindle",
    img: "ereader",
    title: "Kindle Paperwhite Signature, 32 GB",
    price: "$189.99",
    state: "claimed",
    by: "marcus",
  },
  {
    id: "throw",
    img: "throw",
    title: "Barefoot Dreams CozyChic Throw",
    price: "$147",
    state: "bought",
    by: "maya",
  },
  {
    id: "candle",
    img: "candle",
    title: "Boy Smells Hinoki Fantôme Candle",
    price: "$38",
    state: "open",
  },
  {
    id: "book",
    img: "book",
    title: "Penguin Clothbound Classics, set of four",
    price: "$96",
    state: "bought",
    by: "priya",
  },
  {
    id: "balm",
    img: "hand-balm",
    title: "Aesop Resurrection Hand Balm",
    price: "$33",
    state: "open",
  },
];

// ---------- giver's view of Ruth's list ----------
function giver() {
  const o = P.ruth;
  const body = `
<header class="hero" style="--dye:${dye(o.cloth)}">
  <div class="weave ${cl(o.cloth)}"></div>
  <div class="hero-in">
    ${bar("Family")}
    <a class="back" href="home.html">${icon.back}Family</a>
    <div class="hero-row">
      <div class="who"><div><h1>${o.name}</h1><p class="sub">7 wishes · 3 still open · you’re getting 2</p></div></div>
    </div>
  </div>
</header>
<main class="sheet"><div class="sheet-in">
  <div class="toolbar">
    <div class="seg" role="tablist" aria-label="Show"><button role="tab" aria-selected="true" data-f="all">All 7</button><button role="tab" aria-selected="false" data-f="open">Open 3</button><button role="tab" aria-selected="false" data-f="taken">Under wraps 4</button></div>
    <p class="secret">${icon.lock}Ruth can’t see any of the wrapping.</p>
  </div>
  <ul class="pile">${RUTH.map((w) => wish(w, o)).join("")}
  </ul>
</div></main>
${tabs("Family")}
<div class="scrim" data-close></div>
<aside class="opened" role="dialog" aria-modal="true" aria-labelledby="ot" hidden>
  <button class="x" data-close aria-label="Close">${icon.x}</button>
  <div class="cloth-edge"><div class="weave ${cl(P.maya.cloth)}"></div><figure><img src="${IMG}/dutch-oven.jpg" alt="A teal enameled Dutch oven on a stove"></figure></div>
  <div class="body">
    <h2 id="ot">Le Creuset Round Dutch Oven, 5.5 qt</h2>
    <div class="priceline"><b class="num">$420</b><span class="topwish">${icon.star}Ruth’s top wish</span><a class="store" href="#">lecreuset.com${icon.out}</a></div>
    <blockquote class="note"><cite>Ruth says</cite>Sea Salt if they have it. Mine finally chipped.</blockquote>
    <div class="group">
      <h3>Group gift · 3 chipping in</h3>
      <ul><li>${pbundle(P.maya)}You</li><li>${pbundle(P.daniel)}Daniel</li><li>${pbundle(P.elena)}Elena</li></ul>
    </div>
    <div class="actions"><button class="btn block">Mark it bought</button><button class="btn quiet block">Leave the group</button></div>
    <p class="fine">${icon.lock}Only givers see this. Ruth sees her wish, nothing more.</p>
  </div>
</aside>`;
  const script = `
const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
const dlg = document.querySelector(".opened");
function open(card){
  dlg.hidden = false;
  const go = () => { document.body.classList.add("open"); dlg.querySelector(".x").focus(); };
  if (!card || reduce) return requestAnimationFrame(go);
  card.classList.add("untying");
  setTimeout(go, 380);
  setTimeout(() => card.classList.remove("untying"), 1100);
}
function close(){ document.body.classList.remove("open"); setTimeout(() => (dlg.hidden = true), 450); }
document.querySelectorAll("[data-open]").forEach(b => b.addEventListener("click", () => open(b.closest(".wish"))));
document.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", close));
addEventListener("keydown", e => e.key === "Escape" && close());
document.querySelectorAll(".seg button").forEach(b => b.addEventListener("click", () => {
  document.querySelectorAll(".seg button").forEach(x => x.setAttribute("aria-selected", x === b));
  document.querySelectorAll(".wish").forEach(w => (w.hidden = b.dataset.f !== "all" && w.dataset.state !== b.dataset.f));
}));
if (location.hash === "#open") open(null);`;
  return doc({ title: "Ruth’s list", body, script });
}

// ---------- family home ----------
function home() {
  const person = (k, sub, yours, href = "#") => `
        <a class="person" href="${href}">
          <span class="bundlewrap">${pbundle(P[k])}</span>
          <b>${P[k].name}</b>
          <small>${sub}</small>
          <span class="end">${yours ? `<span class="yours"><span class="long">You’re getting </span><span class="short">Yours · </span>${yours}</span>` : ""}${icon.go}</span>
        </a>`;
  const body = `
<header class="hero sky">
  <div class="snow"></div>
  <div class="hero-in">
    ${bar("Family")}
    <div class="hero-row" style="margin-top:22px">
      <div><h1>The Castellano family</h1><p class="sub">Eleven people, one secret list. Open anyone’s to see what they’re hoping for.</p></div>
    </div>
  </div>
</header>
<main class="sheet"><div class="sheet-in cols">
  <div>
    <section class="section">
      <h2>Everyone <small>9 grown-ups</small></h2>
      <div class="people">
        ${person("ruth", "7 wishes · 3 still open", 2, "giver.html")}
        ${person("daniel", "8 wishes · 5 still open", 1)}
        ${person("tom", "5 wishes · 3 still open", 1)}
        ${person("priya", "9 wishes · 4 still open")}
        ${person("sam", "4 wishes · 3 still open")}
        ${person("elena", "6 wishes · all under wraps")}
        ${person("marcus", "6 wishes · 2 still open")}
        ${person("arjun", "3 wishes · 3 still open")}
      </div>
    </section>
    <section class="section">
      <h2>Kids <small>you manage Leo and Nora’s lists</small></h2>
      <div class="people">
        ${person("leo", "11 wishes · 6 still open")}
        ${person("nora", "8 wishes · 2 still open")}
      </div>
    </section>
  </div>
  <aside class="rail section">
    <div class="summary">
      <span class="stack">${pbundle(P.ruth)}${pbundle(P.tom)}${pbundle(P.daniel)}</span>
      <b>You’re getting 4 gifts</b>
      <p>for Ruth, Tom and Daniel · 1 bought</p>
      <a class="btn block" href="#">${icon.bag}My shopping list</a>
    </div>
    <div class="mine-row">
      ${pbundle(P.maya)}
      <span><b>My list</b><small>7 wishes</small></span>
      <a class="btn quiet" href="add.html">${icon.plus}Add a wish</a>
    </div>
  </aside>
</div></main>
${tabs("Family")}`;
  return doc({ title: "The Castellano family", body });
}

// ---------- my list, as its owner: no claim data of any kind ----------
const MINE = [
  {
    id: "sweater",
    img: "sweater",
    title: "Everlane Alpaca Crew, Oat",
    price: "$128",
    top: 1,
    state: "open",
  },
  {
    id: "robe",
    img: "robe",
    title: "Parachute Classic Turkish Cotton Robe",
    price: "$109",
    state: "open",
  },
  { id: "earbuds", img: "earbuds", title: "Sony LinkBuds S", price: "$148", state: "open" },
  {
    id: "planner",
    img: "planner",
    title: "Hobonichi Techo Cousin, 2027",
    price: "$62",
    state: "open",
  },
  { id: "mug", img: "mug", title: "East Fork Mug, Eggshell", price: "$44", state: "open" },
  {
    id: "herbs",
    img: "herb-garden",
    title: "Windowsill herb planter set",
    price: "$56",
    state: "open",
  },
  {
    id: "seeds",
    img: "seeds",
    title: "Floret seed collection, cut flowers",
    price: "$39",
    state: "open",
  },
];

function owner() {
  const o = P.maya;
  const body = `
<header class="hero" style="--dye:${dye(o.cloth)}">
  <div class="weave ${cl(o.cloth)}"></div>
  <div class="hero-in">
    ${bar("My list")}
    <div class="hero-row" style="margin-top:22px">
      <div><h1>My list</h1><p class="sub">7 wishes, wrapped in your cloth.</p></div>
      <a class="btn on-cloth" href="add.html">${icon.plus}Add a wish</a>
    </div>
  </div>
</header>
<main class="sheet"><div class="sheet-in">
  <div class="toolbar">
    <p class="secret">${icon.lock}Who’s getting what stays under wraps, even from you. That’s the fun part.</p>
  </div>
  <ul class="pile">${MINE.map((w) => wish(w, o, "Open to edit")).join("")}
      <li class="wish">
        <a class="wrap addtile" href="add.html"><span class="win">${icon.plus}<b>Add a wish</b><small>Paste a link and we fill in the rest</small></span></a>
      </li>
  </ul>
</div></main>
${tabs("My list")}`;
  return doc({ title: "My list", body });
}

// ---------- add a wish from a link ----------
function add() {
  const o = P.maya;
  const body = `
<header class="hero slim" style="--dye:${dye(o.cloth)}">
  <div class="weave ${cl(o.cloth)}"></div>
  <div class="hero-in">
    ${bar("My list")}
    <a class="back" href="owner.html">${icon.back}My list</a>
    <h1>Add a wish</h1>
  </div>
</header>
<main class="sheet"><div class="sheet-in formcols">
  <form class="form" action="#">
    <div class="field">
      <label for="url">Paste a link</label>
      <div class="paste"><input id="url" type="url" inputmode="url" value="https://www.everlane.com/products/womens-alpaca-crew-oat"><button class="btn quiet" type="button">Fetch</button></div>
      <p class="found">${icon.check}Found it on everlane.com. Fix anything that looks off.</p>
    </div>
    <div class="field"><label for="name">What is it?</label><input id="name" type="text" value="Everlane Alpaca Crew, Oat"></div>
    <div class="row2">
      <div class="field"><label for="price">Price</label><input id="price" type="text" inputmode="decimal" value="$128"></div>
      <label class="check"><input type="checkbox" checked><span><b>Top wish</b><small>Givers see a star on it</small></span></label>
    </div>
    <div class="field"><label for="note">Note for givers <span class="opt">optional</span></label><textarea id="note" rows="3">Size M. Oat first, heather grey if it’s sold out.</textarea></div>
    <div class="formactions"><button class="btn" type="submit">Add to my list</button><a class="btn quiet" href="owner.html">Cancel</a></div>
    <p class="fine">Got a few? <a class="link" href="#">Paste several links at once</a></p>
  </form>
  <aside class="preview">
    <h2>How givers will see it</h2>
    <ul class="pile one">${wish(MINE[0], o, "Preview")}</ul>
  </aside>
</div></main>
${tabs("My list")}`;
  return doc({ title: "Add a wish", body });
}

// ---------- sign in ----------
const GOOGLE = `<svg width="20" height="20" viewBox="0 0 18 18" aria-hidden="true"><path fill="#4285F4" d="M17.64 9.2c0-.637-.057-1.251-.164-1.84H9v3.481h4.844a4.14 4.14 0 0 1-1.796 2.716v2.259h2.908c1.702-1.567 2.684-3.875 2.684-6.615z"/><path fill="#34A853" d="M9 18c2.43 0 4.467-.806 5.956-2.18l-2.908-2.259c-.806.54-1.837.86-3.048.86-2.344 0-4.328-1.584-5.036-3.711H.957v2.332A8.997 8.997 0 0 0 9 18z"/><path fill="#FBBC05" d="M3.964 10.71A5.41 5.41 0 0 1 3.682 9c0-.593.102-1.170.282-1.71V4.958H.957A8.996 8.996 0 0 0 0 9c0 1.452.348 2.827.957 4.042l3.007-2.332z"/><path fill="#EA4335" d="M9 3.58c1.321 0 2.508.454 3.44 1.345l2.582-2.58C13.463.891 11.426 0 9 0A8.997 8.997 0 0 0 .957 4.958L3.964 7.29C4.672 5.163 6.656 3.58 9 3.58z"/></svg>`;

function signin() {
  const heap = [
    ["ruth", 148, 8, 0],
    ["tom", 118, 31, 14],
    ["priya", 104, 55, 0],
    ["daniel", 132, 71, 10],
    ["marcus", 96, -2, 30],
    ["sam", 110, 20, 44],
    ["elena", 124, 44, 38],
    ["arjun", 92, 68, 52],
  ]
    .map(
      ([k, s, x, y]) =>
        `<span style="width:${s}px;left:${x}%;bottom:${y}%">${pbundle(P[k])}</span>`,
    )
    .join("");
  const body = `
<main class="hero sky door">
  <div class="snow"></div>
  <div class="door-in">
    <div class="pitch">
      <a class="brand big" href="#">${bundleGlyph("mark")}<b>Under Wraps</b></a>
      <h1>Everyone’s wishes in one place. Who’s getting what stays under wraps.</h1>
      <p class="invite">${pbundle(P.ruth)}<span><b>Ruth invited you</b> to the Castellano family.</span></p>
      <button class="btn google">${GOOGLE}Continue with Google</button>
      <p class="small">Invite only. Your own list never shows you who claimed what.</p>
    </div>
    <div class="heap" aria-hidden="true">${heap}</div>
  </div>
</main>`;
  return doc({ title: "Sign in", body });
}

// ---------- logo and app icon ----------
function iconSvg(kind) {
  const open = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" role="img" aria-label="Under Wraps">`;
  if (kind === "flat")
    return `${open}<rect width="512" height="512" fill="#131a3d"/><g transform="translate(70 66) scale(3.1)" fill="#f4f6fb"><path d="${BODY_PATH}"/><g transform="translate(20 6)"><path d="M35 31C24 29 10 20 4 4c15 2 28 9 37 21Z"/><path d="M45 31c11-2 25-11 31-27-15 2-28 9-37 21Z"/><ellipse cx="40" cy="31.5" rx="11" ry="8.6"/></g></g></svg>`;
  const d = `<defs>${defsInner(1, new Set(["seigaiha-beni"]))}<radialGradient id="vig" cx=".5" cy=".5" r=".72"><stop offset=".45" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".42"/></radialGradient><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0f1534"/><stop offset="1" stop-color="#232f66"/></linearGradient></defs>`;
  if (kind === "bundle") {
    const fill = "url(#c-seigaiha-beni)";
    return (
      `${open}${d}<rect width="512" height="512" fill="url(#sky)"/>` +
      `<g transform="translate(73 62) scale(3.05)">` +
      `<ellipse cx="60" cy="111" rx="43" ry="5" fill="#000" opacity=".3"/>` +
      `<path d="${BODY_PATH}" fill="${fill}"/><path d="${BODY_PATH}" fill="url(#sh-body)"/>` +
      `<path d="M60 40C50 58 35 77 19 93M60 40c10 18 25 37 41 53" fill="none" stroke="#000" stroke-opacity=".22" stroke-width="1.3"/>` +
      `<g transform="translate(20 6)">${knotParts(fill, false)}</g></g></svg>`
    );
  }
  // knot: the icon is the cloth itself, tied in the middle
  return (
    `${open}${d}<g transform="scale(2.6)"><rect width="200" height="200" fill="url(#c-seigaiha-beni)"/></g>` +
    `<path d="M256 256 0 0M256 256 512 0M256 256 0 512M256 256 512 512" fill="none" stroke="#000" stroke-opacity=".2" stroke-width="5"/>` +
    `<path d="M250 256-6 0M250 256 506 0" fill="none" stroke="#fff" stroke-opacity=".1" stroke-width="3"/>` +
    `<rect width="512" height="512" fill="url(#vig)"/>` +
    `<ellipse cx="256" cy="288" rx="92" ry="40" fill="#000" opacity=".28"/>` +
    `<g transform="translate(76 126) scale(4.5)">${knotParts("#f6f2ef", false)}</g></svg>`
  );
}

function logo() {
  const tile = (kind, name, line) => `
    <figure class="lg">
      <div class="sizes"><img class="s1" src="icon-${kind}.svg" alt=""><img class="s2" src="icon-${kind}.svg" alt=""><img class="s3" src="icon-${kind}.svg" alt=""><img class="s4" src="icon-${kind}.svg" alt=""></div>
      <figcaption><b>${name}</b>${line}</figcaption>
    </figure>`;
  const body = `
<main class="logosheet">
  <h1>Under Wraps · mark and app icon</h1>
  <div class="lgs">
    ${tile("bundle", "1 · The bundle", "A berry cloth bundle on the winter night sky.")}
    ${tile("knot", "2 · The knot", "The icon is the cloth itself, tied in the middle.")}
    ${tile("flat", "3 · The silhouette", "One flat shape. Plainest, clearest when tiny.")}
  </div>
  <div class="lockups">
    <div class="lock light"><span class="brand big">${bundleGlyph("mark")}<b>Under Wraps</b></span></div>
    <div class="lock dark"><span class="brand big">${bundleGlyph("mark")}<b>Under Wraps</b></span></div>
    <div class="lock cloth cloth-seigaiha-beni"><span class="brand big">${bundleGlyph("mark")}<b>Under Wraps</b></span></div>
  </div>
</main>`;
  return doc({ title: "Mark and app icon", body });
}

const pages = { giver, home, owner, add, signin, logo };
for (const k of ["bundle", "knot", "flat"])
  writeFileSync(resolve(root, `icon-${k}.svg`), iconSvg(k));
for (const [name, make] of Object.entries(pages)) {
  writeFileSync(resolve(root, `${name}.html`), make());
  console.log(`${name}.html`);
}
