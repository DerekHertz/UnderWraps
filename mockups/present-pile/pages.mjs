// Direction A: Present Pile. Patterned wrapping paper, satin ribbon, a lid that lifts.
import { APP_NAME, family, members, deeItems, myItems, draftItem, usd, initials, esc, pick, giftAttrs, giftLabel } from "../_shared/data.mjs";
import { icons } from "../_shared/icons.mjs";

const PAPERS = ["paper-dots", "paper-stripe", "paper-gingham", "paper-confetti", "paper-wave", "paper-chevron"];
const FONTS = "https://fonts.googleapis.com/css2?family=Caprasimo&family=Nunito+Sans:opsz,wght@6..12,400;6..12,600;6..12,700;6..12,800&display=swap";

const bow = `<svg class="bow" viewBox="0 0 80 44" aria-hidden="true"><path d="M40 24C30 6 8 2 6 14c-2 11 20 12 34 10z"/><path d="M40 24C50 6 72 2 74 14c2 11-20 12-34 10z"/><path class="bow-tail" d="M37 26l-12 17 8-2 4 3 1-18zM43 26l12 17-8-2-4 3-1-18z"/><rect x="34" y="17" width="12" height="12" rx="4"/></svg>`;

const page = ({ title, body, dialog = false, cls = "" }) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} · ${APP_NAME}</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="${FONTS}">
<link rel="stylesheet" href="style.css">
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
  <span class="avatar avatar-me" title="Signed in as Jordan">J</span>
</header>`;

// ---------- Family home ----------
const dots = (m) => {
  const open = m.items - m.claimed;
  return `<span class="dots" aria-hidden="true">${Array.from({ length: m.items }, (_, i) => `<i class="${i < m.claimed ? "on" : ""}"></i>`).join("")}</span>`;
};

const memberCard = (m) => {
  const paper = pick(m.id + "x", PAPERS);
  const open = m.items - m.claimed;
  const href = m.id === "dee" ? "list-dee.html" : m.me ? "my-list.html" : "#";
  let status;
  if (m.me) status = `<span class="m-status">${m.items} wishes</span>`;
  else if (m.items === 0) status = `<span class="m-status m-empty">No list yet</span>`;
  else if (open === 0) status = `${dots(m)}<span class="m-status m-done">${icons.check} All covered</span>`;
  else status = `${dots(m)}<span class="m-status"><b>${open}</b> of ${m.items} still open</span>`;
  const badge = m.kid ? `<span class="badge">Kid</span>` : "";
  const sub = m.mine ? `<span class="m-sub">You manage</span>` : m.managedBy ? `<span class="m-sub">Managed by ${m.managedBy}</span>` : "";
  return `<li class="${m.me ? "m-me" : ""}"><a class="member ${paper}" href="${href}">
    <span class="m-paper"><span class="m-ribbon"></span>${bow}</span>
    <span class="m-card">
      <span class="m-name">${m.me ? "My list" : esc(m.name)} ${badge}</span>
      ${sub}
      ${status}
    </span></a></li>`;
};

const home = () => {
  const me = members.find((m) => m.me);
  const kids = members.filter((m) => m.mine);
  const rest = members.filter((m) => !m.me && !m.mine);
  const wishing = rest.filter((m) => m.items > m.claimed).sort((a, b) => (b.items - b.claimed) - (a.items - a.claimed));
  const covered = rest.filter((m) => m.items > 0 && m.items === m.claimed);
  const none = rest.filter((m) => m.items === 0);
  return page({
    title: `${family.name} family`,
    body: `${header("family")}
<main class="wrap home">
  <section class="home-hero">
    <div>
      <h1>The ${family.name} family</h1>
      <p class="lede">Hi Jordan. ${wishing.length} people still have wishes nobody has picked yet.</p>
    </div>
    <button class="btn btn-secondary invite" type="button">${icons.copy}<span>Copy invite link</span></button>
  </section>
  <ul class="members" role="list">
    ${memberCard(me)}${kids.map(memberCard).join("")}
  </ul>
  <h2 class="group-h">Still wishing <span class="count">${wishing.length}</span></h2>
  <ul class="members" role="list">${wishing.map(memberCard).join("")}</ul>
  <h2 class="group-h">All covered <span class="count">${covered.length}</span></h2>
  <ul class="members members-quiet" role="list">${covered.map(memberCard).join("")}${none.map(memberCard).join("")}</ul>
</main>`,
  });
};

// ---------- Wrapped tile ----------
const size = (p) => (p >= 100 ? "size-l" : p >= 30 ? "size-m" : "size-s");

const tile = (owner, item) => {
  const paper = pick(item.id, PAPERS);
  const tag =
    item.claim === "me"
      ? `<span class="claim claim-me">${icons.check}Claimed by you</span>`
      : item.claim
      ? `<span class="claim claim-other">${icons.gift}Claimed by ${esc(item.claim.replace(/^(Grandma|Uncle|Aunt) /, ""))}</span>`
      : "";
  return `<li class="pile-item ${size(item.price)}">
  <button class="gift ${paper} ${item.claim ? "is-claimed" : ""} ${item.claim && item.claim !== "me" ? "is-taken" : ""}" type="button" aria-label="${esc(giftLabel(owner, item))}" ${giftAttrs(item)}>
    ${giftInner(item, tag)}
  </button></li>`;
};

const giftInner = (item, tag = "") => `
    <span class="gift-inside" aria-hidden="true"><span class="in-store">${esc(item.store)}</span><span class="in-title">${esc(item.title)}</span><span class="in-price">${usd(item.price)}</span></span>
    <span class="gift-body" aria-hidden="true"></span>
    <span class="gift-lid" aria-hidden="true"></span>
    <span class="ribbon" aria-hidden="true"></span>
    ${bow}
    <span class="label" aria-hidden="true">${tag}<span class="l-title">${esc(item.title)}</span><span class="l-price">${usd(item.price)}</span></span>`;

const detailDialog = `
<dialog id="gift-detail" class="sheet" aria-labelledby="d-title">
  <div class="sheet-paper" aria-hidden="true"></div>
  <button class="sheet-close" type="button" data-close aria-label="Close">${icons.close}</button>
  <p class="d-store" data-slot="store"></p>
  <h2 id="d-title" class="d-title" data-slot="title"></h2>
  <p class="d-price" data-slot="price"></p>
  <p class="d-note" data-slot="note"></p>
  <a class="btn btn-secondary d-link" href="#" target="_blank" rel="noopener noreferrer">${icons.link}<span>View product</span></a>
  <div class="d-claim" data-claim-slot></div>
</dialog>
<template id="claim-none"><button class="btn btn-primary" type="button">${icons.gift}<span>I'll get this</span></button><p class="fine">Dee will never see who picked it.</p></template>
<template id="claim-me"><p class="claim claim-me claim-lg">${icons.check}Claimed by you</p><button class="btn btn-ghost" type="button">Unclaim</button></template>
<template id="claim-other"><p class="claim claim-other claim-lg">${icons.gift}Claimed by {name}</p><button class="btn btn-primary" type="button" disabled>I'll get this</button><p class="fine">{name} already has this one covered. Maybe another wish?</p></template>`;

const viewer = () => {
  const open = deeItems.filter((i) => !i.claim).length;
  const mine = deeItems.filter((i) => i.claim === "me").length;
  return page({
    title: "Aunt Dee's list",
    dialog: true,
    body: `${header("family")}
<main class="wrap list">
  <a class="back" href="index.html">${icons.back}<span>Family</span></a>
  <section class="list-hero">
    <span class="avatar avatar-lg paper-wave" aria-hidden="true">D</span>
    <div>
      <h1>Aunt Dee's list</h1>
      <p class="lede">${deeItems.length} wishes. ${open} still open, ${mine} you're getting.</p>
    </div>
  </section>
  <ul class="pile" role="list">${deeItems.map((i) => tile("Aunt Dee", i)).join("")}</ul>
</main>`,
  });
};

// ---------- Owner list ----------
const ownerCard = (item) => `<li class="own ${pick(item.id, PAPERS)}">
  <span class="own-edge" aria-hidden="true"></span>
  <div class="own-main">
    <p class="own-store">${esc(item.store)}</p>
    <h3 class="own-title">${esc(item.title)}</h3>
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

const owner = () => page({ title: "My list", body: `${header("mine")}${ownerMain()}` });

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
    <a class="icon-btn" href="my-list.html" aria-label="Close">${icons.close}</a>
    <h2 id="e-title">Add a wish</h2>
  </div>
  <div class="editor-grid">
    <form class="form" onsubmit="return false">
      <label class="field">
        <span class="f-label">Product link</span>
        <span class="f-input f-with-icon">${icons.paste}<input type="url" value="${esc(draftItem.url)}" inputmode="url"></span>
        <span class="f-help">Paste the exact page, size and color included, so nobody buys the wrong one.</span>
      </label>
      <label class="field">
        <span class="f-label">What is it?</span>
        <span class="f-input"><input type="text" value="${esc(draftItem.title)}" maxlength="120"></span>
      </label>
      <label class="field field-price">
        <span class="f-label">Price</span>
        <span class="f-input f-money"><span aria-hidden="true">$</span><input type="text" inputmode="decimal" value="${draftItem.price}"></span>
      </label>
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
      <div class="preview-tile"><div class="gift ${pick(preview.id, PAPERS)}">${giftInner(preview)}</div></div>
    </aside>
  </div>
</section>`,
  });
};

// ---------- Join ----------
const join = () => {
  const stack = [
    { id: "s1", cls: "paper-dots", w: 150, h: 110, x: 0, y: 0, r: -6 },
    { id: "s2", cls: "paper-stripe", w: 120, h: 150, x: 128, y: -40, r: 4 },
    { id: "s3", cls: "paper-gingham", w: 110, h: 90, x: 52, y: -120, r: -2 },
    { id: "s4", cls: "paper-confetti", w: 92, h: 92, x: 236, y: 6, r: 8 },
  ];
  const people = members.slice(0, 7);
  return page({
    title: `Join the ${family.name} family`,
    cls: "join-page",
    body: `<main class="join">
  <div class="join-art" aria-hidden="true">
    <div class="stack">${stack.map((s) => `<div class="gift ${s.cls}" style="--w:${s.w}px;--h:${s.h}px;--x:${s.x}px;--y:${s.y}px;--r:${s.r}deg"><span class="gift-body"></span><span class="gift-lid"></span><span class="ribbon"></span>${bow}</div>`).join("")}</div>
  </div>
  <section class="join-card">
    <p class="wordmark">${APP_NAME}</p>
    <h1>${family.invitedBy} invited you to the ${family.name} family</h1>
    <ul class="faces" role="list" aria-label="Already here">${people.map((m) => `<li class="avatar ${pick(m.id + "x", PAPERS)}">${initials(m.name)}</li>`).join("")}<li class="avatar avatar-more">+${members.length - people.length}</li></ul>
    <p class="lede">${members.length} people already share their wishlists here. Make yours, peek at theirs, and nobody ends up with two of the same thing.</p>
    <button class="btn btn-google" type="button">${icons.google}<span>Continue with Google</span></button>
    <p class="fine">We only use your name and email. Kids don't need an account; a parent adds them.</p>
  </section>
</main>`,
  });
};

// ---------- Unwrap strip (3 frozen frames) ----------
const strip = () => {
  const item = deeItems[5];
  const frame = (p, caption) => `<figure class="frame"><div class="frame-tile"><div class="gift ${pick(item.id, PAPERS)} is-unwrapping" style="--freeze:${-p * 600}ms;--play:paused">${giftInner(item)}</div></div><figcaption>${caption}</figcaption></figure>`;
  return page({
    title: "Unwrap",
    cls: "strip-page",
    body: `<main class="strip">${frame(0.001, "0 ms: tap the gift")}${frame(0.42, "250 ms: bow and ribbon off, lid lifting")}${frame(0.999, "600 ms: unwrapped, then the detail sheet opens")}</main>`,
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
