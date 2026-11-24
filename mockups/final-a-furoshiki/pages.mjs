// Final direction: A (Present Pile) + furoshiki. A's palette, type, layout, hanging tags and pile density,
// but every present is cloth-wrapped and tied with a knot; opening one unties it and the corners fall open.
import { APP_NAME, family, members, groups, myPicks, events, deeItems, myItems, draftItem, usd, initials, shortName, esc, pick, giftAttrs, giftSuffix } from "../_shared/data.mjs";
import { icons } from "../_shared/icons.mjs";
import { seasonHead, pageScript } from "../_shared/season.mjs";

// Six cloths, each a traditional textile pattern recoloured into A's palette (cobalt, butter, tomato, pink, mint, ink on oat).
const CLOTHS = ["cl-wave", "cl-shibori", "cl-lattice", "cl-cloud", "cl-kasuri", "cl-rings"];
const FONTS = "https://fonts.googleapis.com/css2?family=Atkinson+Hyperlegible:ital,wght@0,400;0,700;1,400&family=Young+Serif&display=swap";

// Cloud-scroll motif for the mint cloth, drawn in cobalt and encoded at build time.
const cloudMotif = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="44" viewBox="0 0 64 44"><g fill="none" stroke="#2d4cb3" stroke-width="2.2" stroke-linecap="round"><path d="M5 30c-1-6 6-9 10-5 0-7 11-9 14-2 3-4 11-3 10 4"/><path d="M15 26c1-3 6-3 6 1 0 3-5 4-5 1"/><path d="M38 12c0-4 5-6 8-3 1-5 9-5 10 0 3-1 6 1 5 4"/><path d="M46 10c1-2 4-1 4 1s-3 2-3 0"/></g></svg>`;
const headStyle = `<style>:root{--cloud-motif:url("data:image/svg+xml,${encodeURIComponent(cloudMotif)}")}</style>`;

// A fir sprig tucked into every knot while festive touches are on.
const sprig = (() => {
  const P = [[6, 36], [26, 30], [56, 6]];
  const at = (t) => [(1 - t) ** 2 * P[0][0] + 2 * (1 - t) * t * P[1][0] + t * t * P[2][0], (1 - t) ** 2 * P[0][1] + 2 * (1 - t) * t * P[1][1] + t * t * P[2][1]];
  const needles = [[], []];
  for (let i = 0; i <= 13; i++) {
    const t = 0.12 + i * 0.066, [x, y] = at(t), [x2, y2] = at(t + 0.01);
    const len = Math.hypot(x2 - x, y2 - y), dx = (x2 - x) / len, dy = (y2 - y) / len, L = 10.5 - t * 5;
    for (const side of [1, -1]) {
      const a = 0.95, ex = x + L * (Math.cos(a) * dx - side * Math.sin(a) * dy), ey = y + L * (Math.cos(a) * dy + side * Math.sin(a) * dx);
      needles[(i + (side > 0 ? 0 : 1)) % 2].push(`M${x.toFixed(1)} ${y.toFixed(1)}L${ex.toFixed(1)} ${ey.toFixed(1)}`);
    }
  }
  return `<svg class="sprig xmas" viewBox="0 0 64 44" aria-hidden="true" focusable="false"><path class="sp-stem" d="M${P[0]}Q${P[1]} ${P[2]}"/><path class="sp-n" d="${needles[0].join("")}"/><path class="sp-n2" d="${needles[1].join("")}"/><circle class="sp-b" cx="11" cy="38" r="3"/><circle class="sp-b" cx="17" cy="39.5" r="2.6"/><circle class="sp-b" cx="13" cy="33" r="2.3"/></svg>`;
})();

// Two breaths of air that curl past the bundle as the knot lets go.
const wind = `<svg class="wind" viewBox="0 0 200 200" preserveAspectRatio="none" aria-hidden="true" focusable="false"><path d="M-14 84c40-6 74 2 104-2s44-20 34-28-20 2-12 10"/><path d="M-8 126c46 4 90-2 122 4s36 22 22 26-16-8-6-12"/></svg>`;

// Twinkle lights draped under the header (festive touches only).
const garland = (() => {
  const n = 26, w = 1440, pts = [];
  for (let i = 0; i < n; i++) {
    const x = (i + 0.5) * (w / n), seg = (x % 240) / 240;
    pts.push([x, 8 + Math.sin(seg * Math.PI) * 22]);
  }
  const wire = Array.from({ length: 7 }, (_, k) => `M${k * 240} 6Q${k * 240 + 120} 52 ${k * 240 + 240} 6`).join("");
  return `<div class="garland xmas" aria-hidden="true"><svg viewBox="0 0 1440 48" preserveAspectRatio="xMidYMin slice" focusable="false"><path class="g-wire" d="${wire}"/>${pts.map(([x, y], i) => `<g class="g-bulb g${i % 4}" transform="translate(${x.toFixed(1)} ${y.toFixed(1)})"><rect x="-2.5" y="-2" width="5" height="5" rx="1"/><ellipse cy="9" rx="4.6" ry="6.6"/></g>`).join("")}</svg></div>`;
})();

const page = ({ title, body, dialog = false, cls = "" }) => `<!doctype html>
<html lang="en" data-season="xmas" data-occasion="xmas">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} · ${APP_NAME}</title>
${seasonHead}
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="${FONTS}">
<link rel="stylesheet" href="style.css">
${headStyle}
</head>
<body class="${cls}">
${body}
${dialog ? detailDialog : ""}
${dialog ? '<script src="../_shared/unwrap.js"></script>' : ""}
${pageScript}
</body>
</html>
`;

const header = (active) => `
<header class="topbar">
  <a class="wordmark" href="index.html">${APP_NAME}</a>
  <nav class="topnav" aria-label="Main">
    <a href="index.html" ${active === "family" ? 'aria-current="page"' : ""}>Family</a>
    <a href="my-list.html" ${active === "mine" ? 'aria-current="page"' : ""}>My list</a>
  </nav>
  <span class="avatar-me" title="Signed in as Jordan">J</span>
</header>
${garland}`;

// A tiny cloth bundle with a name sticker: the family's avatars.
const present = (id, letter, cls = "") => `<span class="mini ${pick(id + "x", CLOTHS)} ${cls}" aria-hidden="true"><span class="mini-nub"></span><span class="mini-sticker">${letter}</span></span>`;

// ---------- Family home ----------
const person = (m) => {
  const open = m.items - m.claimed;
  const href = m.id === "dee" ? "list-dee.html" : m.me ? "my-list.html" : "#";
  const bits = [];
  if (m.mine) bits.push("Your kid");
  else if (m.managedBy) bits.push(`Kid · ${shortName(m.managedBy)} manages`);
  if (m.byMe) bits.push(`<span class="p-you">${icons.check}You're getting ${m.byMe}</span>`);
  if (m.fresh) bits.push(`<span class="p-new">${m.fresh} new</span>`);
  let stat;
  if (m.items === 0) stat = `<span class="p-stat p-none">No list yet</span>`;
  else if (open === 0) stat = `<span class="p-stat p-done">${icons.check}All covered</span>`;
  else stat = `<span class="p-stat"><span class="p-num"><b>${open}</b> of ${m.items} open</span><span class="p-bar" aria-hidden="true"><i style="width:${Math.round((m.claimed / m.items) * 100)}%"></i></span></span>`;
  const data = `data-person ${open > 0 ? "data-needs" : ""} ${m.byMe ? "data-mine" : ""}`;
  return `<li ${data}><a class="person ${open === 0 ? "is-quiet" : ""}" href="${href}">
    ${present(m.id, initials(m.name))}
    <span class="p-main"><span class="p-name">${esc(m.name)}</span>${bits.length ? `<span class="p-sub">${bits.join('<span class="sep" aria-hidden="true">·</span>')}</span>` : ""}</span>
    ${stat}
  </a></li>`;
};

const eventTag = () => `<div class="event">
  <span class="event-tag">
    <span class="event-hole" aria-hidden="true"></span>
    ${sprig}
    <span class="event-text"><b class="occ-xmas">${events.xmas.name}</b><b class="occ-bday">${events.plain.name}</b>
    <span class="occ-xmas">${events.xmas.when} · ${events.xmas.days} days</span><span class="occ-bday">${events.plain.when} · ${events.plain.days} days</span></span>
  </span>
  <button class="switch occ-xmas" type="button" data-season-toggle aria-pressed="true"><span class="sw-track" aria-hidden="true"><span class="sw-dot"></span></span><span>Festive touches</span></button>
</div>`;

const picks = (g) => `<section class="picks" aria-labelledby="picks-h">
  <div class="picks-head">
    <span class="picks-stack" aria-hidden="true">${present("jordan", "", "mini-a")}${present("dee", "", "mini-b")}${present("nia", "", "mini-c")}</span>
    <div><h2 id="picks-h">You're getting ${myPicks.length} gifts</h2><p>for ${g.pickPeople} people · ${usd(g.pickTotal)} so far</p></div>
    <a class="picks-more" href="#" aria-label="See all your gifts"><svg class="icon" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg></a>
  </div>
  <ul class="picks-list" role="list">${myPicks.map((p) => `<li><span class="pk-title">${esc(p.title)}</span><span class="pk-for">for ${esc(shortName(p.for))}</span><span class="pk-price">${usd(p.price)}</span></li>`).join("")}</ul>
</section>`;

const home = () => {
  const g = groups();
  return page({
    title: `${family.name} family`,
    cls: "home-page",
    body: `${header("family")}
<main class="wrap home">
  <section class="greet">
    <h1>The ${family.name} family</h1>
    <p class="lede">Hi Jordan. ${g.wishing.length} people still have wishes nobody has picked.</p>
    ${eventTag()}
  </section>
  ${picks(g)}
  <div class="home-main">
    <div class="chips" role="group" aria-label="Show">
      <button class="chip" type="button" data-filter="needs" aria-pressed="false">Wishing <span>${g.wishing.length + g.kids.filter((k) => k.items > k.claimed).length}</span></button>
      <button class="chip" type="button" data-filter="mine" aria-pressed="false">Your picks <span>${members.filter((m) => m.byMe).length}</span></button>
      <button class="chip" type="button" data-filter="all" aria-pressed="true">Everyone <span>${members.length - 1}</span></button>
    </div>
    <section class="group" data-group><h2 class="group-h">Your kids</h2><ul class="people" role="list">${g.kids.map(person).join("")}</ul></section>
    <section class="group" data-group><h2 class="group-h">Still wishing <span>most open first</span></h2><ul class="people" role="list">${g.wishing.map(person).join("")}</ul></section>
    <section class="group" data-group><h2 class="group-h">All covered</h2><ul class="people" role="list">${[...g.covered, ...g.none].map(person).join("")}</ul></section>
  </div>
  <section class="invite">
    <div><h2>Someone missing?</h2><p>Drop the invite link in the family chat. It works for ${family.name}s only.</p></div>
    <button class="btn btn-secondary" type="button">${icons.copy}<span>Copy invite link</span></button>
  </section>
</main>`,
  });
};

// ---------- Furoshiki tile ----------
// Price sets the bundle's footprint in the pile: under $30 small, $30-99 medium (tall), $100+ large (wide).
const size = (p) => (p >= 100 ? "size-l" : p >= 30 ? "size-m" : "size-s");

const claimLine = (item) =>
  item.claim === "me"
    ? `<span class="claim claim-me">${icons.check}Claimed by you</span>`
    : item.claim
    ? `<span class="claim claim-other">${icons.gift}${esc(shortName(item.claim))} is getting it</span>`
    : "";

// The cloth is a base plus four corner flaps (the parts that fall open), with the knot's two ears and nub on top.
const giftInner = (item, claim = "", suffix = "") => `
    <span class="cloth" aria-hidden="true"><i class="base"></i><i class="flap f-t"></i><i class="flap f-r"></i><i class="flap f-b"></i><i class="flap f-l"></i></span>
    <span class="inside" aria-hidden="true"><span class="in-store">${esc(item.store)}</span><span class="in-title">${esc(item.title)}</span><span class="in-price">${usd(item.price)}</span></span>
    <span class="string" aria-hidden="true"></span>
    <span class="knot" aria-hidden="true"><i class="ear ear-l"></i><i class="ear ear-r"></i><i class="nub"></i>${sprig}</span>
    ${wind}
    <span class="tag">${claim}<span class="t-title">${esc(item.title)}</span><span class="t-price">${usd(item.price)}</span>${suffix}</span>`;

const tile = (owner, item) => {
  const cloth = pick(item.id, CLOTHS);
  const taken = item.claim && item.claim !== "me";
  return `<li class="pile-item ${size(item.price)}">
  <button class="gift ${cloth} ${taken ? "is-taken" : ""}" type="button" ${giftAttrs(item)} data-paper="${cloth}">${giftInner(item, claimLine(item), giftSuffix(owner))}</button></li>`;
};

const detailDialog = `
<dialog id="gift-detail" class="sheet" aria-labelledby="d-title">
  <div class="sheet-cloth" data-paper-slot="sheet-cloth" aria-hidden="true"></div>
  <button class="sheet-close" type="button" data-close aria-label="Close">${icons.close}</button>
  <div class="sheet-body">
    <p class="d-store" data-slot="store"></p>
    <h2 id="d-title" class="d-title" data-slot="title"></h2>
    <p class="d-price" data-slot="price"></p>
    <div class="d-note"><span class="d-from">From Dee</span><p data-slot="note"></p></div>
    <div class="d-claim" data-claim-slot></div>
    <a class="btn btn-secondary d-link" href="#" target="_blank" rel="noopener noreferrer">${icons.link}<span>View product</span></a>
  </div>
</dialog>
<template id="claim-none"><button class="btn btn-primary" type="button">${icons.gift}<span>I'll get this</span></button><p class="fine">Dee will never see who picked it.</p></template>
<template id="claim-me"><p class="claim claim-me claim-lg">${icons.check}Claimed by you</p><button class="btn btn-ghost" type="button">Unclaim</button></template>
<template id="claim-other"><p class="claim claim-other claim-lg">${icons.gift}{name} is getting this</p><button class="btn btn-primary" type="button" disabled>I'll get this</button><p class="fine">{name} already has it covered. Maybe another wish?</p></template>`;

const viewer = () => {
  const open = deeItems.filter((i) => !i.claim).length;
  const mine = deeItems.filter((i) => i.claim === "me").length;
  return page({
    title: "Aunt Dee's list",
    dialog: true,
    cls: "list-page",
    body: `${header("family")}
<main class="wrap list">
  <a class="back" href="index.html">${icons.back}<span>Family</span></a>
  <section class="list-hero">
    ${present("dee", "D", "mini-lg")}
    <div>
      <h1>Aunt Dee's list</h1>
      <p class="lede">${deeItems.length} wishes · <b>${open} still open</b> · you're getting ${mine}</p>
    </div>
  </section>
  <ul class="pile" role="list">${deeItems.map((i) => tile("Aunt Dee", i)).join("")}</ul>
</main>`,
  });
};

// ---------- Owner list ----------
const ownerCard = (item) => `<li class="own ${pick(item.id, CLOTHS)}">
  <span class="own-edge" aria-hidden="true"></span>
  <div class="own-main">
    <h3 class="own-title">${esc(item.title)}</h3>
    <p class="own-store">${esc(item.store)}</p>
    ${item.note ? `<p class="own-note">${esc(item.note)}</p>` : ""}
  </div>
  <p class="own-price">${usd(item.price)}</p>
  <div class="own-actions">
    <a class="btn btn-ghost btn-sm" href="edit-item.html">${icons.edit}<span>Edit</span></a>
    <button class="btn btn-ghost btn-sm" type="button">${icons.trash}<span>Remove</span></button>
  </div>
</li>`;

const ownerMain = () => `
<main class="wrap mine">
  <section class="mine-hero">
    <div>
      <h1>My list</h1>
      <p class="lede">${myItems.length} wishes. Whatever your family picks stays a surprise, even from you.</p>
    </div>
    <a class="btn btn-primary" href="edit-item.html">${icons.plus}<span>Add a wish</span></a>
  </section>
  <ul class="own-list" role="list">${myItems.map(ownerCard).join("")}</ul>
</main>`;

const owner = () => page({ title: "My list", cls: "mine-page", body: `${header("mine")}${ownerMain()}` });

// ---------- Add / edit ----------
const edit = () => {
  const preview = { id: "new1", title: draftItem.title, price: Number(draftItem.price), store: "rei.com" };
  return page({
    title: "Add a wish",
    cls: "has-modal",
    body: `${header("mine")}${ownerMain()}
<div class="scrim" aria-hidden="true"></div>
<section class="editor" role="dialog" aria-modal="true" aria-labelledby="e-title">
  <div class="editor-head">
    <h2 id="e-title">Add a wish</h2>
    <a class="icon-btn" href="my-list.html" aria-label="Close">${icons.close}</a>
  </div>
  <div class="editor-grid">
    <form class="form" onsubmit="return false">
      <label class="field">
        <span class="f-label">Paste a product link</span>
        <span class="f-input f-with-icon">${icons.link}<input type="url" value="${esc(draftItem.url)}" inputmode="url"><button class="f-paste" type="button">${icons.paste}<span>Paste</span></button></span>
        <span class="f-ok">${icons.check}Got it from rei.com. Check the size and color are right.</span>
      </label>
      <div class="field-row">
        <label class="field field-grow">
          <span class="f-label">What is it?</span>
          <span class="f-input"><input type="text" value="${esc(draftItem.title)}" maxlength="120"></span>
        </label>
        <label class="field field-price">
          <span class="f-label">Price</span>
          <span class="f-input f-money"><span aria-hidden="true">$</span><input type="text" inputmode="decimal" value="${draftItem.price}"></span>
        </label>
      </div>
      <label class="field">
        <span class="f-label">Note for your family <span class="opt">optional</span></span>
        <span class="f-input"><textarea rows="2" maxlength="500">${esc(draftItem.note)}</textarea></span>
      </label>
      <div class="form-actions">
        <a class="btn btn-ghost" href="my-list.html">Cancel</a>
        <button class="btn btn-primary" type="submit">${icons.plus}<span>Add to my list</span></button>
      </div>
    </form>
    <aside class="preview" aria-label="Preview">
      <p class="preview-label">How your family will see it</p>
      <div class="preview-tile"><div class="gift ${pick(preview.id, CLOTHS)}">${giftInner(preview)}</div></div>
    </aside>
  </div>
</section>`,
  });
};

// ---------- Join ----------
const join = () => {
  const stack = [
    { cls: "cl-wave", w: 156, h: 124, x: 0, y: 0, r: -5, k: 78 },
    { cls: "cl-lattice", w: 122, h: 150, x: 136, y: -30, r: 4, k: 70 },
    { cls: "cl-rings", w: 112, h: 102, x: 40, y: -112, r: -3, k: 62 },
    { cls: "cl-cloud", w: 94, h: 96, x: 238, y: 8, r: 7, k: 56 },
  ];
  const people = members.slice(0, 7);
  return page({
    title: `Join the ${family.name} family`,
    cls: "join-page",
    body: `${garland}<main class="join">
  <div class="join-art" aria-hidden="true">
    <div class="stack">${stack.map((s) => `<div class="gift ${s.cls}" style="--w:${s.w}px;--h:${s.h}px;--x:${s.x}px;--y:${s.y}px;--r:${s.r}deg;--k:${s.k}px"><span class="cloth"><i class="base"></i></span><span class="knot"><i class="ear ear-l"></i><i class="ear ear-r"></i><i class="nub"></i>${sprig}</span></div>`).join("")}</div>
  </div>
  <section class="join-card">
    <p class="wordmark">${APP_NAME}</p>
    <h1>${family.invitedBy} invited you to the ${family.name} family</h1>
    <ul class="faces" role="list" aria-label="${members.length} people already here">${people.map((m) => `<li>${present(m.id, initials(m.name))}</li>`).join("")}<li class="face-more">+${members.length - people.length}</li></ul>
    <p class="lede">${members.length} people already keep their wishlists here. Make yours, peek at theirs, and nobody ends up with two of the same thing.</p>
    <button class="btn btn-google" type="button">${icons.google}<span>Continue with Google</span></button>
    <p class="fine">We only use your name and email. Kids don't need an account; a parent adds them.</p>
  </section>
</main>`,
  });
};

// ---------- Unwrap strip (3 frozen frames) ----------
const strip = () => {
  const item = deeItems[5];
  const frame = (p, caption) => `<figure class="frame"><div class="frame-tile"><div class="gift ${pick(item.id, CLOTHS)} is-unwrapping" data-static style="--freeze:${-p * 600}ms;--play:paused">${giftInner(item, "", "")}</div></div><figcaption>${caption}</figcaption></figure>`;
  return page({
    title: "Unwrap",
    cls: "strip-page",
    body: `<main class="strip">${frame(0.001, "0 ms: tap the bundle")}${frame(0.43, "260 ms: the knot slips, the corners unfold")}${frame(0.999, "600 ms: laid open, then the sheet rises")}</main>`,
  });
};

export const pages = {
  "index.html": home,
  "list-dee.html": viewer,
  "my-list.html": owner,
  "edit-item.html": edit,
  "join.html": join,
  "unwrap-strip.html": strip,
};
