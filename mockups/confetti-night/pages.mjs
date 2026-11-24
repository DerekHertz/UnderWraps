// Direction C: Confetti Night. Jewel-tone paper on a deep plum night, tiles that tear open, numbers up front.
import { APP_NAME, family, members, deeItems, myItems, draftItem, usd, initials, shortName, esc, pick, giftAttrs, giftLabel } from "../_shared/data.mjs";
import { icons } from "../_shared/icons.mjs";

const PAPERS = ["pp-pink", "pp-marigold", "pp-teal", "pp-tangerine", "pp-lilac"];
const FONTS = "https://fonts.googleapis.com/css2?family=Hanken+Grotesk:wght@400;500;600;700;800&family=Shrikhand&display=swap";

// One zigzag shared by both halves so the tear lines up exactly.
const TEETH = 9;
const zig = Array.from({ length: TEETH * 2 + 1 }, (_, i) => [(i / (TEETH * 2)) * 100, i % 2 ? 61 : 53]);
const topClip = `polygon(0 0, 100% 0, ${[...zig].reverse().map(([x, y]) => `${x.toFixed(2)}% ${y}%`).join(", ")})`;
const botClip = `polygon(${zig.map(([x, y]) => `${x.toFixed(2)}% ${y}%`).join(", ")}, 100% 100%, 0 100%)`;
const tearCss = `<style>.half-top{clip-path:${topClip}}.half-bot{clip-path:${botClip}}</style>`;

const page = ({ title, body, dialog = false, cls = "" }) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark">
<title>${esc(title)} · ${APP_NAME}</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="${FONTS}">
<link rel="stylesheet" href="style.css">
${tearCss}
</head>
<body class="${cls}">
${body}
${dialog ? detailDialog : ""}
${dialog ? '<script src="../_shared/unwrap.js"></script>' : ""}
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
  <span class="me" title="Signed in as Jordan">J</span>
</header>`;

// ---------- Family home: a scoreboard of what's left ----------
const row = (m) => {
  const open = m.items - m.claimed;
  const href = m.id === "dee" ? "list-dee.html" : m.me ? "my-list.html" : "#";
  const color = pick(m.id, PAPERS);
  let right;
  if (m.me) right = `<span class="big">${m.items}</span><span class="big-label">wishes</span>`;
  else if (m.items === 0) right = `<span class="none">No list yet</span>`;
  else if (open === 0) right = `<span class="done">${icons.check}All covered</span>`;
  else right = `<span class="big">${open}</span><span class="big-label">of ${m.items} left</span>`;
  const sub = m.mine ? "Your kid" : m.managedBy ? `Kid, managed by ${shortName(m.managedBy)}` : m.kid ? "Kid" : "";
  return `<li><a class="row ${m.me ? "row-me" : ""} ${open === 0 && !m.me ? "row-done" : ""}" href="${href}">
    <span class="dot ${color}" aria-hidden="true">${m.me ? "J" : initials(m.name)}</span>
    <span class="row-name">${m.me ? "My list" : esc(m.name)}${sub ? `<span class="row-sub">${sub}</span>` : ""}</span>
    <span class="row-right">${right}</span>
  </a></li>`;
};

const confetti = (n, seed = 1) =>
  Array.from({ length: n }, (_, i) => {
    const r = (k) => ((Math.sin(seed * 97 + i * 13.7 + k * 7.3) + 1) / 2);
    const shape = ["c-dot", "c-bar", "c-tri", "c-squig"][i % 4];
    return `<i class="cf ${shape} ${PAPERS[i % PAPERS.length]}" style="left:${(r(1) * 100).toFixed(1)}%;top:${(r(2) * 100).toFixed(1)}%;rotate:${Math.round(r(3) * 360)}deg"></i>`;
  }).join("");

const home = () => {
  const me = members.find((m) => m.me);
  const others = members.filter((m) => !m.me).sort((a, b) => {
    const oa = a.items === 0 ? 0.5 : a.items - a.claimed, ob = b.items === 0 ? 0.5 : b.items - b.claimed;
    return ob - oa;
  });
  const left = others.reduce((s, m) => s + (m.items - m.claimed), 0);
  return page({
    title: `${family.name} family`,
    body: `${header("family")}
<main class="home">
  <section class="hero">
    <div class="hero-confetti" aria-hidden="true">${confetti(16, 3)}</div>
    <h1>The ${family.name}s</h1>
    <p class="lede">${left} wishes still up for grabs across ${others.filter((m) => m.items > m.claimed).length} people.</p>
    <button class="btn btn-ghost" type="button">${icons.copy}<span>Copy invite link</span></button>
  </section>
  <ul class="board" role="list">${row(me)}${others.map(row).join("")}</ul>
</main>`,
  });
};

// ---------- Torn-paper tile ----------
const BITS = [[-70, -60], [60, -70], [90, 10], [-90, 20], [-30, 70], [40, 64], [0, -90], [-60, -10]];

const tileInner = (item, seal = "") => {
  const print = `<span class="print"><span class="p-title">${esc(item.title)}</span><span class="p-price">${usd(item.price)}</span></span>`;
  return `
    <span class="inside" aria-hidden="true"><span class="in-store">${esc(item.store)}</span><span class="in-title">${esc(item.title)}</span><span class="in-price">${usd(item.price)}</span></span>
    <span class="half half-top" aria-hidden="true">${print}</span>
    <span class="half half-bot" aria-hidden="true">${print}</span>
    <span class="strip-tab" aria-hidden="true"><span>pull</span></span>
    <span class="bits" aria-hidden="true">${BITS.map(([x, y], i) => `<i class="${PAPERS[(i + 2) % PAPERS.length]}" style="--dx:${x}px;--dy:${y}px"></i>`).join("")}</span>
    ${seal}`;
};

const seal = (item) =>
  item.claim === "me"
    ? `<span class="seal seal-me" aria-hidden="true">${icons.check}<span>Claimed by you</span></span>`
    : item.claim
    ? `<span class="seal seal-other" aria-hidden="true">${icons.lock}<span>${esc(shortName(item.claim))} has it</span></span>`
    : "";

const tile = (owner, item) => `<li>
  <button class="tear ${pick(item.id, PAPERS)} ${item.claim && item.claim !== "me" ? "is-taken" : ""} ${item.claim === "me" ? "is-mine" : ""}" type="button" aria-label="${esc(giftLabel(owner, item))}" ${giftAttrs(item)}>${tileInner(item, seal(item))}</button></li>`;

const detailDialog = `
<dialog id="gift-detail" class="sheet" aria-labelledby="d-title">
  <button class="sheet-close" type="button" data-close aria-label="Close">${icons.close}</button>
  <p class="d-store" data-slot="store"></p>
  <h2 id="d-title" class="d-title" data-slot="title"></h2>
  <p class="d-price" data-slot="price"></p>
  <p class="d-note" data-slot="note"></p>
  <div class="d-actions">
    <div class="d-claim" data-claim-slot></div>
    <a class="btn btn-ghost" href="#" target="_blank" rel="noopener noreferrer">${icons.link}<span>View product</span></a>
  </div>
</dialog>
<template id="claim-none"><button class="btn btn-primary" type="button">${icons.gift}<span>I'll get this</span></button><p class="fine">Dee won't know it was you.</p></template>
<template id="claim-me"><p class="seal-inline seal-me">${icons.check}Claimed by you</p><button class="btn btn-ghost" type="button">Unclaim</button></template>
<template id="claim-other"><p class="seal-inline seal-other">${icons.lock}Claimed by {name}</p><button class="btn btn-primary" type="button" disabled>I'll get this</button><p class="fine">{name} is getting this one. Plenty more to pick from.</p></template>`;

const viewer = () => {
  const open = deeItems.filter((i) => !i.claim).length;
  const mine = deeItems.filter((i) => i.claim === "me").length;
  return page({
    title: "Aunt Dee's list",
    dialog: true,
    body: `${header("family")}
<main class="list">
  <a class="back" href="index.html">${icons.back}<span>Everyone</span></a>
  <section class="list-hero">
    <h1>Aunt Dee</h1>
    <p class="score"><span class="big">${open}</span><span class="big-label">of ${deeItems.length} still up for grabs. You're getting ${mine}.</span></p>
  </section>
  <ul class="tears" role="list">${deeItems.map((i) => tile("Aunt Dee", i)).join("")}</ul>
</main>`,
  });
};

// ---------- Owner list ----------
const ownRow = (item, i) => `<li class="own">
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
  <div class="edit-grid">
    <form class="form" onsubmit="return false">
      <h1>Add a wish</h1>
      <label class="field">
        <span class="f-label">Paste the product link</span>
        <input class="f-input" type="url" inputmode="url" value="${esc(draftItem.url)}">
        <span class="f-ok">${icons.check}Link looks good: rei.com</span>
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
    body: `<main class="join">
  <div class="join-confetti" aria-hidden="true">${confetti(34, 7)}</div>
  <section class="join-card">
    <p class="wordmark">${APP_NAME}</p>
    <h1>You're invited!</h1>
    <p class="join-sub">${family.invitedBy} wants you in the ${family.name} family wishlist.</p>
    <ul class="faces" role="list" aria-label="${members.length} people already here">${people.map((m) => `<li class="dot ${pick(m.id, PAPERS)}">${initials(m.name)}</li>`).join("")}<li class="dot dot-more">+${members.length - people.length}</li></ul>
    <button class="btn btn-google" type="button">${icons.google}<span>Continue with Google</span></button>
    <p class="fine">Everyone keeps one list. You can see who's getting what for everyone but yourself.</p>
  </section>
</main>`,
  });
};

// ---------- Unwrap strip ----------
const strip = () => {
  const item = deeItems[3];
  const frame = (p, caption) => `<figure class="frame"><div class="tear ${pick(item.id, PAPERS)} is-unwrapping" style="--freeze:${-p * 600}ms;--play:paused">${tileInner(item)}</div><figcaption>${caption}</figcaption></figure>`;
  return page({
    title: "Unwrap",
    cls: "strip-page",
    body: `<main class="strip">${frame(0.001, "0 ms: tap the gift")}${frame(0.4, "240 ms: strip zips off, paper tears")}${frame(0.999, "600 ms: unwrapped, then the detail sheet opens")}</main>`,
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
