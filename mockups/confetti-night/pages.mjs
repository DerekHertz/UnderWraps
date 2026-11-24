// Direction C: Confetti Night. Jewel-tone paper on a deep plum night, tiles that tear open, numbers up front.
import { APP_NAME, family, members, groups, myPicks, events, deeItems, myItems, draftItem, usd, initials, shortName, esc, pick, giftAttrs, giftSuffix } from "../_shared/data.mjs";
import { icons } from "../_shared/icons.mjs";
import { seasonHead, pageScript } from "../_shared/season.mjs";

const PAPERS = ["pp-pink", "pp-marigold", "pp-teal", "pp-tangerine", "pp-lilac"];
const FONTS = "https://fonts.googleapis.com/css2?family=Hanken+Grotesk:wght@400;500;600;700;800&family=Shrikhand&display=swap";

// One zigzag shared by both halves so the tear lines up exactly.
const TEETH = 9;
const zig = Array.from({ length: TEETH * 2 + 1 }, (_, i) => [(i / (TEETH * 2)) * 100, i % 2 ? 61 : 53]);
const topClip = `polygon(0 0, 100% 0, ${[...zig].reverse().map(([x, y]) => `${x.toFixed(2)}% ${y}%`).join(", ")})`;
const botClip = `polygon(${zig.map(([x, y]) => `${x.toFixed(2)}% ${y}%`).join(", ")}, 100% 100%, 0 100%)`;
const tearCss = `<style>.half-top{clip-path:${topClip}}.half-bot{clip-path:${botClip}}</style>`;

const page = ({ title, body, dialog = false, cls = "" }) => `<!doctype html>
<html lang="en" data-season="xmas" data-occasion="xmas">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark">
<title>${esc(title)} · ${APP_NAME}</title>
${seasonHead}
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="${FONTS}">
<link rel="stylesheet" href="style.css">
${tearCss}
</head>
<body class="${cls}">
${body}
${dialog ? detailDialog : ""}
${dialog ? '<script src="../_shared/unwrap.js"></script>' : ""}
${pageScript}
</body>
</html>
`;

// Festive touches: a draped string of party bulbs along the top of every page.
const lights = (() => {
  const n = 24, w = 1440, span = 360;
  const bulbs = Array.from({ length: n }, (_, i) => {
    const x = (i + 0.5) * (w / n), t = (x % span) / span;
    return [x, 4 + Math.sin(t * Math.PI) * 30];
  });
  const wire = Array.from({ length: 4 }, (_, k) => `M${k * span} 2Q${k * span + span / 2} 66 ${(k + 1) * span} 2`).join("");
  return `<div class="lights xmas" aria-hidden="true"><svg viewBox="0 0 1440 56" preserveAspectRatio="xMidYMin slice" focusable="false"><path class="l-wire" d="${wire}"/>${bulbs.map(([x, y], i) => `<circle class="l-bulb ${PAPERS[i % PAPERS.length]}" cx="${x.toFixed(1)}" cy="${(y + 7).toFixed(1)}" r="5.5"/>`).join("")}</svg></div>`;
})();

const header = (active) => `
${lights}
<header class="topbar">
  <a class="wordmark" href="index.html">${APP_NAME}</a>
  <nav class="topnav" aria-label="Main">
    <a href="index.html" ${active === "family" ? 'aria-current="page"' : ""}>Family</a>
    <a href="my-list.html" ${active === "mine" ? 'aria-current="page"' : ""}>My list</a>
  </nav>
  <span class="me" title="Signed in as Jordan">J</span>
</header>`;

const confetti = (n, seed = 1) =>
  Array.from({ length: n }, (_, i) => {
    const r = (k) => (Math.sin(seed * 97 + i * 13.7 + k * 7.3) + 1) / 2;
    const shape = ["c-dot", "c-bar", "c-tri", "c-squig", "c-star xmas"][i % 5];
    return `<i class="cf ${shape} ${PAPERS[i % PAPERS.length]}" style="left:${(r(1) * 100).toFixed(1)}%;top:${(r(2) * 100).toFixed(1)}%;rotate:${Math.round(r(3) * 360)}deg"></i>`;
  }).join("");

// ---------- Family home: a line-up poster of who still needs gifts ----------
const row = (m) => {
  const open = m.items - m.claimed;
  const href = m.id === "dee" ? "list-dee.html" : m.me ? "my-list.html" : "#";
  let num;
  if (m.items === 0) num = `<span class="num num-none" aria-hidden="true">–</span>`;
  else if (open === 0) num = `<span class="num num-done" aria-hidden="true">${icons.check}</span>`;
  else num = `<span class="num ${pick(m.id, PAPERS)}">${open}</span>`;
  const sub = [];
  if (m.mine) sub.push("Your kid");
  else if (m.managedBy) sub.push(`Kid · ${shortName(m.managedBy)} manages`);
  sub.push(m.items === 0 ? "No list yet" : open === 0 ? "All covered" : `of ${m.items} left`);
  const tags = [m.byMe ? `<span class="you">${icons.check}You ×${m.byMe}</span>` : "", m.fresh ? `<span class="fresh">${m.fresh} new</span>` : ""].join("");
  const data = `data-person ${open > 0 ? "data-needs" : ""} ${m.byMe ? "data-mine" : ""}`;
  return `<li ${data}><a class="row ${open === 0 ? "row-done" : ""}" href="${href}">
    ${num}
    <span class="row-name">${esc(m.name)}<span class="row-sub">${sub.join(" · ")}</span></span>
    <span class="row-tags">${tags}</span>
  </a></li>`;
};

const home = () => {
  const g = groups();
  const mine = members.filter((m) => m.byMe).length;
  return page({
    title: `${family.name} family`,
    cls: "home-page",
    body: `${header("family")}
<main class="home">
  <section class="hero">
    <div class="hero-confetti" aria-hidden="true">${confetti(18, 3)}</div>
    <p class="marquee"><span class="occ-xmas">${events.xmas.name} · <b>${events.xmas.days}</b> days</span><span class="occ-bday">${events.plain.name} · <b>${events.plain.days}</b> days</span></p>
    <h1>The ${family.name}s</h1>
    <p class="lede"><b>${g.openTotal} wishes</b> still up for grabs across ${g.wishing.length} people.</p>
    <button class="switch occ-xmas" type="button" data-season-toggle aria-pressed="true"><span class="sw-track" aria-hidden="true"><span class="sw-dot"></span></span><span>Festive touches</span></button>
  </section>
  <a class="bringing" href="#">
    <span class="bring-num">${myPicks.length}</span>
    <span class="bring-text"><b>gifts you're bringing</b><span>for ${g.pickPeople} people · ${usd(g.pickTotal)}</span></span>
    <svg class="icon" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>
  </a>
  <div class="chips" role="group" aria-label="Show">
    <button class="chip" type="button" data-filter="needs" aria-pressed="false">Wishing <span>${g.wishing.length + g.kids.filter((k) => k.items > k.claimed).length}</span></button>
    <button class="chip" type="button" data-filter="mine" aria-pressed="false">Yours <span>${mine}</span></button>
    <button class="chip" type="button" data-filter="all" aria-pressed="true">Everyone <span>${members.length - 1}</span></button>
  </div>
  <section class="group" data-group><h2 class="group-h">Your kids</h2><ul class="board" role="list">${g.kids.map(row).join("")}</ul></section>
  <section class="group" data-group><h2 class="group-h">Still wishing</h2><ul class="board" role="list">${g.wishing.map(row).join("")}</ul></section>
  <section class="group" data-group><h2 class="group-h">Covered</h2><ul class="board board-quiet" role="list">${[...g.covered, ...g.none].map(row).join("")}</ul></section>
  <section class="invite">
    <p><b>Someone missing?</b> Send them the invite link.</p>
    <button class="btn btn-ghost" type="button">${icons.copy}<span>Copy invite link</span></button>
  </section>
</main>`,
  });
};

// ---------- Torn-paper tile ----------
const BITS = [[-150, -120], [130, -140], [170, -20], [-170, -10], [-80, 120], [90, 130], [10, -170], [-130, 60], [150, 80], [-30, -150], [60, -90], [-100, -70], [40, 170], [-170, 120], [180, -90], [-10, 110]];

const tileInner = (item, seal = "", suffix = "") => {
  // Each half carries only the text it shows, so nothing is duplicated behind the clip.
  const top = `<span class="print"><span class="p-title">${esc(item.title)}</span></span>`;
  const bot = `<span class="print print-bot"><span class="p-price">${usd(item.price)}</span></span>`;
  return `
    <span class="flash" aria-hidden="true"></span>
    <span class="inside" aria-hidden="true"><span class="in-store">${esc(item.store)}</span><span class="in-title">${esc(item.title)}</span><span class="in-price">${usd(item.price)}</span></span>
    <span class="half half-top">${top}</span>
    <span class="half half-bot">${bot}</span>
    <span class="strip-tab" aria-hidden="true"><span>${icons.back}</span></span>
    <span class="bits" aria-hidden="true">${BITS.map(([x, y], i) => `<i class="${PAPERS[(i + 2) % PAPERS.length]} ${["b-dot", "b-bar", "b-tri", "b-star"][i % 4]}" style="--dx:${x}px;--dy:${y}px;--r:${(i * 67) % 360}deg"></i>`).join("")}</span>
    ${seal}${suffix}`;
};

const seal = (item) =>
  item.claim === "me"
    ? `<span class="seal seal-me">${icons.check}<span>Yours<span class="visually-hidden">, claimed by you</span></span></span>`
    : item.claim
    ? `<span class="seal seal-other"><span>${esc(shortName(item.claim))} <br>has it</span></span>`
    : "";

const tile = (owner, item) => `<li>
  <button class="tear ${pick(item.id, PAPERS)} ${item.claim && item.claim !== "me" ? "is-taken" : ""} ${item.claim === "me" ? "is-mine" : ""}" type="button" ${giftAttrs(item)}>${tileInner(item, seal(item), giftSuffix("Aunt Dee"))}</button></li>`;

const sheetConfetti = Array.from({ length: 22 }, (_, i) => `<i class="${PAPERS[i % PAPERS.length]} ${["b-dot", "b-bar", "b-tri", "b-star"][i % 4]}" style="left:${((i * 37) % 100).toFixed(0)}%;--d:${(i % 7) * 60}ms;--r:${(i * 53) % 360}deg"></i>`).join("");

const detailDialog = `
<dialog id="gift-detail" class="sheet" aria-labelledby="d-title">
  <div class="sheet-confetti" aria-hidden="true">${sheetConfetti}</div>
  <button class="sheet-close" type="button" data-close aria-label="Close">${icons.close}</button>
  <p class="d-store" data-slot="store"></p>
  <h2 id="d-title" class="d-title" data-slot="title"></h2>
  <p class="d-price" data-slot="price"></p>
  <div class="d-note"><span class="d-from">Dee says</span><p data-slot="note"></p></div>
  <div class="d-actions">
    <div class="d-claim" data-claim-slot></div>
    <a class="btn btn-ghost" href="#" target="_blank" rel="noopener noreferrer">${icons.link}<span>View product</span></a>
  </div>
</dialog>
<template id="claim-none"><button class="btn btn-primary" type="button">${icons.gift}<span>I'll get this</span></button><p class="fine">Dee won't know it was you.</p></template>
<template id="claim-me"><p class="seal-inline seal-me">${icons.check}Claimed by you</p><button class="btn btn-ghost" type="button">Unclaim</button></template>
<template id="claim-other"><p class="seal-inline seal-other">${icons.lock}{name} is getting this</p><button class="btn btn-primary" type="button" disabled>I'll get this</button><p class="fine">Plenty more to pick from.</p></template>`;

const viewer = () => {
  const open = deeItems.filter((i) => !i.claim).length;
  const mine = deeItems.filter((i) => i.claim === "me").length;
  return page({
    title: "Aunt Dee's list",
    dialog: true,
    cls: "list-page",
    body: `${header("family")}
<main class="list">
  <a class="back" href="index.html">${icons.back}<span>Everyone</span></a>
  <section class="list-hero">
    <h1>Aunt Dee</h1>
    <p class="score"><span class="big">${open}</span><span class="big-label">of ${deeItems.length} still up for grabs<br>You're getting ${mine}</span></p>
  </section>
  <ul class="tears" role="list">${deeItems.map((i) => tile("Aunt Dee", i)).join("")}</ul>
</main>`,
  });
};

// ---------- Owner list ----------
const ownRow = (item) => `<li class="own">
  <span class="own-dot ${pick(item.id, PAPERS)}" aria-hidden="true"></span>
  <div class="own-main">
    <h3>${esc(item.title)}</h3>
    <p class="own-meta"><a href="#">${esc(item.store)}</a></p>
    ${item.note ? `<p class="own-note">“${esc(item.note)}”</p>` : ""}
  </div>
  <p class="own-price">${usd(item.price)}</p>
  <div class="own-actions"><a class="icon-btn" href="edit-item.html" aria-label="Edit ${esc(item.title)}">${icons.edit}</a><button class="icon-btn" type="button" aria-label="Remove ${esc(item.title)}">${icons.trash}</button></div>
</li>`;

const owner = () => page({
  title: "My list",
  cls: "mine-page",
  body: `${header("mine")}
<main class="mine">
  <section class="mine-side">
    <h1>My list</h1>
    <p class="lede">${myItems.length} wishes. Nobody will tell you what's been picked, so it all stays a surprise.</p>
    <a class="btn btn-primary" href="edit-item.html">${icons.plus}<span>Add a wish</span></a>
  </section>
  <ol class="own-list" role="list">${myItems.map(ownRow).join("")}</ol>
</main>`,
});

// ---------- Add / edit: full page, big type ----------
const edit = () => {
  const preview = { id: "d4", title: draftItem.title, price: Number(draftItem.price), store: "rei.com" };
  return page({
    title: "Add a wish",
    cls: "edit-page",
    body: `${header("mine")}
<main class="edit">
  <a class="back" href="my-list.html">${icons.back}<span>My list</span></a>
  <h1 class="edit-h">Add a wish</h1>
  <div class="edit-grid">
    <form class="form" onsubmit="return false">
      <label class="field">
        <span class="f-label">Paste the product link</span>
        <span class="f-link"><input class="f-input" type="url" inputmode="url" value="${esc(draftItem.url)}"><button class="f-paste" type="button">${icons.paste}<span>Paste</span></button></span>
        <span class="f-ok">${icons.check}Found it: rei.com</span>
      </label>
      <label class="field">
        <span class="f-label">What is it?</span>
        <input class="f-input" type="text" value="${esc(draftItem.title)}" maxlength="120">
      </label>
      <label class="field field-price">
        <span class="f-label">About how much?</span>
        <span class="f-money"><span aria-hidden="true">$</span><input class="f-input" type="text" inputmode="decimal" value="${draftItem.price}"></span>
      </label>
      <label class="field">
        <span class="f-label">Anything to know? <span class="opt">Optional</span></span>
        <textarea class="f-input" rows="2" maxlength="500">${esc(draftItem.note)}</textarea>
      </label>
      <div class="form-actions">
        <button class="btn btn-primary" type="submit">${icons.plus}<span>Add to my list</span></button>
        <a class="btn btn-ghost" href="my-list.html">Cancel</a>
      </div>
    </form>
    <aside class="preview" aria-label="Preview">
      <p class="f-label">Your family will see</p>
      <div class="tear pp-teal preview-tile">${tileInner(preview)}</div>
    </aside>
  </div>
</main>`,
  });
};

// ---------- Join: party poster ----------
const join = () => {
  const people = members.slice(0, 8);
  return page({
    title: `Join the ${family.name} family`,
    cls: "join-page",
    body: `${lights}<main class="join">
  <div class="join-confetti" aria-hidden="true">${confetti(36, 7)}</div>
  <section class="join-card">
    <p class="wordmark">${APP_NAME}</p>
    <h1>You're invited!</h1>
    <p class="join-sub">${family.invitedBy} wants you on the ${family.name} family wishlist.</p>
    <ul class="faces" role="list" aria-label="${members.length} people already here">${people.map((m) => `<li class="dot ${pick(m.id, PAPERS)}">${initials(m.name)}</li>`).join("")}<li class="dot dot-more">+${members.length - people.length}</li></ul>
    <button class="btn btn-google" type="button">${icons.google}<span>Continue with Google</span></button>
    <p class="fine">Everyone keeps one list. You see who's getting what for everyone but yourself.</p>
  </section>
</main>`,
  });
};

// ---------- Unwrap strip ----------
const strip = () => {
  const item = deeItems[3];
  const frame = (p, caption) => `<figure class="frame"><div class="tear ${pick(item.id, PAPERS)} is-unwrapping" data-static style="--freeze:${-p * 600}ms;--play:paused">${tileInner(item)}</div><figcaption>${caption}</figcaption></figure>`;
  return page({
    title: "Unwrap",
    cls: "strip-page",
    body: `<main class="strip">${frame(0.001, "0 ms: tap the gift")}${frame(0.36, "220 ms: strip zips, paper tears, confetti pops")}${frame(0.999, "600 ms: torn open, then the sheet slides up")}</main>`,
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
