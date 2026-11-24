// Direction B: Parcel Post. Kraft parcels tied with twine, price as postage, members as a sheet of stamps.
import { APP_NAME, family, members, deeItems, myItems, draftItem, usd, initials, shortName, esc, pick, giftAttrs, giftLabel } from "../_shared/data.mjs";
import { icons } from "../_shared/icons.mjs";

const STAMPS = ["st-blue", "st-marigold", "st-plum", "st-teal", "st-rose", "st-kraft"];
const FONTS = "https://fonts.googleapis.com/css2?family=Instrument+Sans:wght@400;500;600;700&family=Patrick+Hand&family=Zilla+Slab:wght@500;600;700&display=swap";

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
  <a class="wordmark" href="index.html"><span class="postmark-dot" aria-hidden="true"></span>${APP_NAME}</a>
  <nav class="topnav" aria-label="Main">
    <a href="index.html" ${active === "family" ? 'aria-current="page"' : ""}>Family</a>
    <a href="my-list.html" ${active === "mine" ? 'aria-current="page"' : ""}>My list</a>
  </nav>
  <span class="me" title="Signed in as Jordan">J</span>
</header>`;

// ---------- Family home: a sheet of stamps ----------
const postmark = (text) => `<svg class="cancel" viewBox="0 0 120 70" aria-hidden="true"><circle cx="40" cy="35" r="26"/><circle cx="40" cy="35" r="20"/><path d="M70 22c8-5 16 5 24 0s16 5 24 0M70 35c8-5 16 5 24 0s16 5 24 0M70 48c8-5 16 5 24 0s16 5 24 0"/><text x="40" y="39" text-anchor="middle">${text}</text></svg>`;

const stamp = (m) => {
  const open = m.items - m.claimed;
  const href = m.id === "dee" ? "list-dee.html" : m.me ? "my-list.html" : "#";
  const color = m.me ? "st-blue" : pick(m.id, STAMPS);
  let value, line;
  if (m.me) { value = `${m.items}`; line = `${m.items} wishes`; }
  else if (m.items === 0) { value = ""; line = "No list yet"; }
  else if (open === 0) { value = ""; line = "All covered"; }
  else { value = `${open}`; line = `${open} of ${m.items} open`; }
  const done = !m.me && m.items > 0 && open === 0;
  const empty = m.items === 0;
  return `<li class="${m.me ? "stamp-me" : ""}"><a class="stamp ${color} ${done ? "is-done" : ""} ${empty ? "is-empty" : ""}" href="${href}">
    <span class="stamp-face">
      ${value ? `<span class="stamp-value" aria-hidden="true">${value}</span>` : ""}
      <span class="stamp-initial" aria-hidden="true">${m.me ? "J" : initials(m.name)}</span>
      ${done ? postmark("ALL SET") : ""}
    </span>
    <span class="stamp-name">${m.me ? "My list" : esc(m.name)}${m.kid ? ` <span class="kid">kid</span>` : ""}</span>
    <span class="stamp-line ${done ? "line-done" : ""}">${done ? icons.check : ""}${line}${m.mine ? ", you manage" : ""}</span>
  </a></li>`;
};

const home = () => {
  const me = members.find((m) => m.me);
  const others = members.filter((m) => !m.me).sort((a, b) => {
    const oa = a.items === 0 ? -1 : a.items - a.claimed, ob = b.items === 0 ? -1 : b.items - b.claimed;
    return (b.mine - a.mine) || (ob - oa);
  });
  const waiting = others.filter((m) => m.items > m.claimed).length;
  return page({
    title: `${family.name} family`,
    body: `${header("family")}
<main class="home">
  <aside class="home-side">
    <h1>The ${family.name} family</h1>
    <p class="lede">${waiting} of ${others.length} people still have open wishes. The number on each stamp is how many are left.</p>
    <div class="invite">
      <p class="invite-h">Bring someone in</p>
      <p class="invite-url">${family.inviteUrl}</p>
      <button class="btn btn-primary" type="button">${icons.copy}<span>Copy invite link</span></button>
    </div>
  </aside>
  <section class="sheet-of-stamps" aria-label="Family members">
    <ul class="stamps" role="list">${stamp(me)}${others.map(stamp).join("")}</ul>
  </section>
</main>`,
  });
};

// ---------- Parcel tile ----------
const knot = `<svg class="knot" viewBox="0 0 60 40" aria-hidden="true"><path d="M30 20c-8-14-24-14-22-4 2 8 14 6 22 4zM30 20c8-14 24-14 22-4-2 8-14 6-22 4z"/><path d="M28 21c-4 6-8 12-12 17M32 21c4 6 8 12 12 17"/><circle cx="30" cy="20" r="4"/></svg>`;

const parcelInner = (owner, item, ink = "") => `
    <span class="inside" aria-hidden="true"><span class="in-store">${esc(item.store)}</span><span class="in-title">${esc(item.title)}</span><span class="in-price">${usd(item.price)}</span></span>
    <span class="flap flap-l" aria-hidden="true"></span><span class="flap flap-r" aria-hidden="true"></span>
    <span class="twine twine-v" aria-hidden="true"></span><span class="twine twine-h" aria-hidden="true"></span>
    ${knot}
    <span class="postage" aria-hidden="true"><span>${usd(item.price)}</span></span>
    <span class="ship" aria-hidden="true">
      <span class="ship-to">To ${esc(owner)}</span>
      <span class="ship-title">${esc(item.title)}</span>
      <span class="ship-from">from ${esc(item.store)}</span>
    </span>
    ${ink}`;

const inkStamp = (item) =>
  item.claim === "me"
    ? `<span class="ink ink-me" aria-hidden="true">${icons.check}Claimed by you</span>`
    : item.claim
    ? `<span class="ink ink-other" aria-hidden="true">${icons.lock}Claimed by ${esc(shortName(item.claim))}</span>`
    : "";

const parcel = (owner, item) => `<li>
  <button class="parcel ${item.claim && item.claim !== "me" ? "is-taken" : ""}" type="button" aria-label="${esc(giftLabel(owner, item))}" ${giftAttrs(item)}>${parcelInner(shortName(owner), item, inkStamp(item))}</button></li>`;

const detailDialog = `
<dialog id="gift-detail" class="sheet" aria-labelledby="d-title">
  <div class="sheet-stripe" aria-hidden="true"></div>
  <button class="sheet-close" type="button" data-close aria-label="Close">${icons.close}</button>
  <p class="d-store">from <span data-slot="store"></span></p>
  <h2 id="d-title" class="d-title" data-slot="title"></h2>
  <p class="d-price" data-slot="price"></p>
  <p class="d-note" data-slot="note"></p>
  <div class="d-actions">
    <a class="btn btn-outline" href="#" target="_blank" rel="noopener noreferrer">${icons.link}<span>View product</span></a>
    <div class="d-claim" data-claim-slot></div>
  </div>
</dialog>
<template id="claim-none"><button class="btn btn-primary" type="button">${icons.gift}<span>I'll get this</span></button><p class="fine">Dee won't see who's getting it.</p></template>
<template id="claim-me"><p class="ink ink-me ink-lg">${icons.check}Claimed by you</p><button class="btn btn-quiet" type="button">Unclaim</button></template>
<template id="claim-other"><p class="ink ink-other ink-lg">${icons.lock}Claimed by {name}</p><button class="btn btn-primary" type="button" disabled>I'll get this</button><p class="fine">{name} is already getting this one.</p></template>`;

const viewer = () => {
  const open = deeItems.filter((i) => !i.claim).length;
  const mine = deeItems.filter((i) => i.claim === "me").length;
  return page({
    title: "Aunt Dee's list",
    dialog: true,
    body: `${header("family")}
<main class="list">
  <aside class="list-side">
    <a class="back" href="index.html">${icons.back}<span>Family</span></a>
    <div class="who">
      <span class="stamp-mini st-teal" aria-hidden="true">D</span>
      <div>
        <h1>Aunt Dee</h1>
        <p class="lede">${deeItems.length} wishes on her list</p>
      </div>
    </div>
    <dl class="tally">
      <div><dt>Still open</dt><dd>${open}</dd></div>
      <div><dt>You're getting</dt><dd>${mine}</dd></div>
      <div><dt>Others have</dt><dd>${deeItems.length - open - mine}</dd></div>
    </dl>
    <div class="filters" role="group" aria-label="Show">
      <button class="chip" aria-pressed="true" type="button">All</button>
      <button class="chip" aria-pressed="false" type="button">Open</button>
      <button class="chip" aria-pressed="false" type="button">Mine</button>
    </div>
  </aside>
  <ul class="parcels" role="list">${deeItems.map((i) => parcel("Aunt Dee", i)).join("")}</ul>
</main>`,
  });
};

// ---------- Owner list: a packing slip ----------
const slipRow = (item) => `<tr>
  <td class="c-item"><span class="r-title">${esc(item.title)}</span><a class="r-store" href="#">${esc(item.store)}</a>${item.note ? `<span class="r-note">${esc(item.note)}</span>` : ""}</td>
  <td class="c-price">${usd(item.price)}</td>
  <td class="c-act"><a class="icon-btn" href="edit-item.html" aria-label="Edit ${esc(item.title)}">${icons.edit}</a><button class="icon-btn" type="button" aria-label="Remove ${esc(item.title)}">${icons.trash}</button></td>
</tr>`;

const ownerMain = () => `
<main class="mine">
  <div class="mine-head">
    <div>
      <h1>My list</h1>
      <p class="lede">You'll never see what's been claimed here. Surprises stay surprises.</p>
    </div>
    <a class="btn btn-primary" href="edit-item.html">${icons.plus}<span>Add a wish</span></a>
  </div>
  <section class="slip" aria-label="My wishes">
    <div class="slip-head"><span class="slip-to">Packing list for Jordan</span><span>${myItems.length} wishes</span></div>
    <table>
      <thead><tr><th scope="col">Wish</th><th scope="col" class="c-price">Price</th><th scope="col"><span class="sr">Actions</span></th></tr></thead>
      <tbody>${myItems.map(slipRow).join("")}</tbody>
    </table>
  </section>
</main>`;

const owner = () => page({ title: "My list", body: `${header("mine")}${ownerMain()}` });

// ---------- Add / edit: side drawer ----------
const edit = () => {
  const preview = { id: "new1", title: draftItem.title, price: Number(draftItem.price), store: "rei.com" };
  return page({
    title: "Add a wish",
    cls: "has-drawer",
    body: `${header("mine")}${ownerMain()}
<div class="scrim" aria-hidden="true"></div>
<section class="drawer" role="dialog" aria-modal="true" aria-labelledby="e-title">
  <div class="drawer-head">
    <h2 id="e-title">Add a wish</h2>
    <a class="icon-btn" href="my-list.html" aria-label="Close">${icons.close}</a>
  </div>
  <form class="form" onsubmit="return false">
    <label class="field">
      <span class="f-label">Link to the exact product</span>
      <span class="f-input"><input type="url" inputmode="url" value="${esc(draftItem.url)}"><button class="paste" type="button">${icons.paste}<span>Paste</span></button></span>
      <span class="f-help">Size and color included, so nobody guesses.</span>
    </label>
    <label class="field">
      <span class="f-label">What it is</span>
      <span class="f-input"><input type="text" value="${esc(draftItem.title)}" maxlength="120"></span>
    </label>
    <div class="field-row">
      <label class="field">
        <span class="f-label">Price</span>
        <span class="f-input"><span class="pre" aria-hidden="true">$</span><input type="text" inputmode="decimal" value="${draftItem.price}"></span>
      </label>
    </div>
    <label class="field">
      <span class="f-label">Note <span class="opt">(optional)</span></span>
      <span class="f-input"><textarea rows="2" maxlength="500">${esc(draftItem.note)}</textarea></span>
    </label>
    <div class="mini-preview" aria-label="Preview">
      <p class="f-label">Your family sees</p>
      <div class="parcel parcel-preview">${parcelInner("Jordan", preview)}</div>
    </div>
    <div class="form-actions">
      <a class="btn btn-quiet" href="my-list.html">Cancel</a>
      <button class="btn btn-primary" type="submit">Add to my list</button>
    </div>
  </form>
</section>`,
  });
};

// ---------- Join: a postcard ----------
const join = () => page({
  title: `Join the ${family.name} family`,
  cls: "join-page",
  body: `<main class="join">
  <article class="postcard">
    <div class="pc-message">
      <p class="wordmark wordmark-ink"><span class="postmark-dot" aria-hidden="true"></span>${APP_NAME}</p>
      <h1>You're invited to the ${family.name} family</h1>
      <p class="hand">Come make a list! Everyone's on here now, even Grandma Ruth. Love, Priya</p>
    </div>
    <div class="pc-address">
      <div class="pc-stamps" aria-hidden="true">
        <span class="stamp-mini st-marigold">W</span>
        ${postmark("WHITFIELD")}
      </div>
      <p class="pc-line"><span>Family</span>${family.name}, ${members.length} people</p>
      <p class="pc-line"><span>From</span>Priya</p>
      <button class="btn btn-google" type="button">${icons.google}<span>Continue with Google</span></button>
      <p class="fine">Just your name and email. Kids don't need accounts, a parent adds them.</p>
    </div>
  </article>
</main>`,
});

// ---------- Unwrap strip ----------
const strip = () => {
  const item = deeItems[1];
  const frame = (p, caption) => `<figure class="frame"><div class="parcel is-unwrapping" style="--freeze:${-p * 600}ms;--play:paused">${parcelInner("Dee", item)}</div><figcaption>${caption}</figcaption></figure>`;
  return page({
    title: "Unwrap",
    cls: "strip-page",
    body: `<main class="strip">${frame(0.001, "0 ms: tap the parcel")}${frame(0.48, "290 ms: twine slips off, paper folds open")}${frame(0.999, "600 ms: unwrapped, then the detail sheet opens")}</main>`,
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
