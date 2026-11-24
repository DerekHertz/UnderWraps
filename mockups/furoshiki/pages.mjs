// Direction D: Furoshiki. A hand-painted winter-cottage world: gifts wrapped in patterned cloth and
// tied with a knot, claims pressed on like a personal seal, a small cloud who keeps you company.
import { APP_NAME, family, members, groups, myPicks, events, deeItems, myItems, draftItem, usd, initials, shortName, esc, pick, giftAttrs, giftSuffix } from "../_shared/data.mjs";
import { icons } from "../_shared/icons.mjs";
import { seasonHead, pageScript } from "../_shared/season.mjs";

const CLOTHS = ["cl-wave", "cl-dot", "cl-peach", "cl-cloud", "cl-sky", "cl-ink"];
const FONTS = "https://fonts.googleapis.com/css2?family=Kaisei+Decol:wght@400;700&family=Klee+One:wght@600&family=Zen+Maru+Gothic:wght@500;700;900&display=swap";

// Small hand-drawn cloud motif used inside the cloud cloth, encoded at build time.
const cloudMotif = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="44" viewBox="0 0 64 44"><g fill="none" stroke="#5c7748" stroke-width="2.2" stroke-linecap="round"><path d="M5 30c-1-6 6-9 10-5 0-7 11-9 14-2 3-4 11-3 10 4"/><path d="M15 26c1-3 6-3 6 1 0 3-5 4-5 1"/><path d="M38 12c0-4 5-6 8-3 1-5 9-5 10 0 3-1 6 1 5 4"/><path d="M46 10c1-2 4-1 4 1s-3 2-3 0"/></g></svg>`;
const headStyle = `<style>:root{--cloud-motif:url("data:image/svg+xml,${encodeURIComponent(cloudMotif)}")}</style>`;

// Filters: a gentle wobble for painted edges, and an uneven ink for pressed seals.
const defs = `<svg class="defs" width="0" height="0" aria-hidden="true" focusable="false">
  <filter id="wob"><feTurbulence type="fractalNoise" baseFrequency=".022" numOctaves="3" seed="4"/><feDisplacementMap in="SourceGraphic" scale="7" xChannelSelector="R" yChannelSelector="G"/></filter>
  <filter id="wob-s"><feTurbulence type="fractalNoise" baseFrequency=".05" numOctaves="2" seed="9"/><feDisplacementMap in="SourceGraphic" scale="2.6" xChannelSelector="R" yChannelSelector="G"/></filter>
  <filter id="ink"><feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="2" seed="11" result="n"/><feColorMatrix in="n" type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 -5 4" result="m"/><feComposite in="SourceGraphic" in2="m" operator="in"/></filter>
</svg>`;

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
${defs}
${body}
${dialog ? detailDialog : ""}
${dialog ? '<script src="../_shared/unwrap.js"></script>' : ""}
${pageScript}
</body>
</html>
`;

// ---------- Kumo, the little cloud ----------
const kumo = (cls = "") => `<svg class="kumo ${cls}" viewBox="0 0 120 92" aria-hidden="true" focusable="false">
  <path class="k-shade" d="M22 78c-14 0-20-12-14-22-8-10 2-24 14-20 2-14 18-20 28-12 8-12 30-10 34 6 14-2 24 10 18 22 10 8 4 26-12 26z"/>
  <path class="k-body" d="M22 72c-12 0-17-11-11-19-7-9 2-21 13-17 2-13 17-18 26-10 8-11 28-9 32 6 13-2 22 9 16 20 9 7 3 22-11 22z"/>
  <ellipse class="k-eye" cx="50" cy="52" rx="3.4" ry="4.4"/><ellipse class="k-eye" cx="72" cy="52" rx="3.4" ry="4.4"/>
  <ellipse class="k-cheek" cx="41" cy="60" rx="6" ry="3.4"/><ellipse class="k-cheek" cx="81" cy="60" rx="6" ry="3.4"/>
  <path class="k-mouth" d="M57 60q4 4 8 0"/>
  <g class="xmas k-scarf"><path d="M28 70c18 7 46 7 64 0l2 8c-20 8-48 8-68 0z"/><path d="M80 74l6 16 7-2-4-15z"/><path class="k-stripe" d="M84 80l7-2M86 85l7-2"/></g>
</svg>`;

// ---------- The painted scene (home + join) ----------
// One 1440x300 painting. Phones crop to the middle (house, fir, lights), laptops see the whole valley.
const rnd = (i, k) => { const x = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return x - Math.floor(x); };
const cloud = (x, y, s) => {
  const puffs = [[-58, 6, 20], [-34, -8, 28], [-4, -22, 34], [30, -12, 30], [58, 0, 22], [80, 10, 14], [-74, 14, 12], [10, 4, 30]];
  const circles = (dy, k = 1) => puffs.map(([px, py, r]) => `<circle cx="${(x + px * s).toFixed(1)}" cy="${(y + (py + dy) * s).toFixed(1)}" r="${(r * s * k).toFixed(1)}"/>`).join("");
  const base = `<rect x="${(x - 86 * s).toFixed(1)}" y="${(y + 4 * s).toFixed(1)}" width="${(176 * s).toFixed(1)}" height="${(22 * s).toFixed(1)}" rx="${(11 * s).toFixed(1)}"/>`;
  return `<g class="cloud"><g class="c-shade">${circles(6)}${base}</g><g class="c-lit">${circles(0)}</g><g class="c-glow">${circles(-6, 0.55)}</g></g>`;
};
// A soft fir: three drooping tiers.
const pine = (x, y, h) => {
  const w = h * 0.36;
  const tier = (top, bot, half) => `M${x} ${top}C${x + half * 0.3} ${top + (bot - top) * 0.5} ${x + half * 0.8} ${bot - 4} ${x + half} ${bot}Q${x} ${bot - 7} ${x - half} ${bot}C${x - half * 0.8} ${bot - 4} ${x - half * 0.3} ${top + (bot - top) * 0.5} ${x} ${top}z`;
  const t = [tier(y - h, y - h * 0.55, w * 0.62), tier(y - h * 0.78, y - h * 0.28, w * 0.82), tier(y - h * 0.52, y, w)];
  const snow = [`M${x - w * 0.12} ${y - h * 0.92}q${w * 0.12} -${h * 0.1} ${w * 0.24} 0q-${w * 0.12} 3 -${w * 0.24} 0z`, `M${x - w * 0.62} ${y - h * 0.56}q${w * 0.62} -7 ${w * 1.24} 0q-${w * 0.62} 5 -${w * 1.24} 0z`, `M${x - w * 0.82} ${y - h * 0.29}q${w * 0.82} -8 ${w * 1.64} 0q-${w * 0.82} 6 -${w * 1.64} 0z`];
  return `<g class="pine"><rect class="trunk" x="${x - 2.5}" y="${y - 4}" width="5" height="9" rx="2"/><path d="${t.join("")}"/><path class="xmas pine-snow" d="${snow.join("")}"/></g>`;
};
const flakes = Array.from({ length: 70 }, (_, i) => `<circle cx="${(rnd(i, 1) * 1440).toFixed(0)}" cy="${(rnd(i, 2) * 270).toFixed(0)}" r="${(1.2 + rnd(i, 3) * 2.2).toFixed(1)}" opacity="${(0.55 + rnd(i, 4) * 0.45).toFixed(2)}"/>`).join("");
// A string of lights from the eave to the big fir.
const lights = (() => {
  const x0 = 788, y0 = 204, x1 = 876, y1 = 212, sag = 14, n = 11;
  const pts = Array.from({ length: n }, (_, i) => { const t = (i + 0.5) / n; return [x0 + (x1 - x0) * t, y0 + (y1 - y0) * t + 4 * sag * t * (1 - t)]; });
  return `<path class="wire" d="M${x0} ${y0}Q${(x0 + x1) / 2} ${(y0 + y1) / 2 + sag * 2} ${x1} ${y1}"/>${pts.map(([x, y], i) => `<circle class="bulb b${i % 3}" cx="${x.toFixed(1)}" cy="${(y + 3).toFixed(1)}" r="3.2"/>`).join("")}`;
})();
// Without festive touches the same line carries washing: three cloths drying.
const washing = `<path class="wire" d="M788 204Q832 232 876 212"/><path class="hang h-a" d="M800 211h14l-1 18h-12z"/><path class="hang h-b" d="M822 216h17l-2 22h-14z"/><path class="hang h-c" d="M850 215h14l-1 16h-12z"/>`;

const scene = (cls = "") => `<div class="scene ${cls}" aria-hidden="true">
<svg viewBox="0 0 1440 300" preserveAspectRatio="xMidYMax slice" focusable="false">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" class="sky-top"/><stop offset=".62" class="sky-mid"/><stop offset="1" class="sky-low"/></linearGradient>
    <linearGradient id="mtn" x1="0" y1="0" x2="0" y2="1"><stop offset="0" class="mtn-top"/><stop offset="1" class="mtn-low"/></linearGradient>
    <linearGradient id="hill2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" class="hl2-top"/><stop offset="1" class="hl2-low"/></linearGradient>
    <linearGradient id="hill1" x1="0" y1="0" x2="0" y2="1"><stop offset="0" class="hl1-top"/><stop offset="1" class="hl1-low"/></linearGradient>
    <radialGradient id="glow" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#ffd9a0" stop-opacity=".7"/><stop offset="1" stop-color="#ffd9a0" stop-opacity="0"/></radialGradient>
  </defs>
  <rect width="1440" height="300" fill="url(#sky)"/>
  <g filter="url(#wob)">
    ${cloud(170, 86, 1.25)}${cloud(540, 58, 0.8)}${cloud(1110, 74, 1.4)}${cloud(1370, 40, 0.7)}${cloud(790, 34, 0.55)}
    <path fill="url(#mtn)" d="M0 206C40 190 70 170 100 168S140 182 160 182C200 160 230 132 262 132S310 158 334 160C370 152 400 148 424 150S500 182 524 184C560 176 580 170 604 172S670 190 694 192C740 176 780 160 822 160S880 174 904 176C940 152 970 128 1002 128S1070 162 1094 166C1130 156 1160 150 1182 150S1260 176 1290 178C1330 166 1360 160 1382 160S1430 170 1440 172V300H0z"/>
    <path class="xmas mtn-snow" d="M240 140Q262 128 286 140Q276 138 270 145Q262 138 252 144Q248 139 240 140zM980 136Q1002 124 1026 136Q1016 134 1010 141Q1002 134 992 140Q988 135 980 136zM408 154Q424 146 442 154Q434 153 429 158Q423 153 415 157Q412 153 408 154zM806 164Q822 156 840 164Q832 163 827 168Q821 163 813 167Q810 163 806 164z"/>
    <path fill="url(#hill2)" d="M0 236C150 212 300 218 470 226S760 204 960 214 1250 210 1440 228V300H0z"/>
    ${pine(1040, 232, 40)}${pine(1066, 234, 30)}${pine(380, 234, 34)}${pine(410, 238, 26)}${pine(560, 236, 24)}${pine(250, 240, 22)}
    <path fill="url(#hill1)" d="M0 258C220 244 420 252 620 246S1000 236 1220 246 1400 252 1440 250V300H0z"/>
  </g>
  <g class="house" filter="url(#wob-s)">
    <circle class="xmas" cx="736" cy="222" r="100" fill="url(#glow)"/>
    <path class="smoke" d="M772 150c-10-12 12-18 2-32s10-22 2-36"/>
    <rect class="chimney" x="763" y="156" width="15" height="30" rx="2"/>
    <path class="wall" d="M680 202h112v54H680z"/>
    <path class="wall-shade" d="M680 202h112v7H680z"/>
    <path class="roof" d="M664 210l72-58 72 58c-3 3-8 3-11 1l-61-49-61 49c-3 2-8 2-11-1z"/>
    <path class="roof" d="M674 204l62-50 62 50z"/>
    <path class="xmas roof-snow" d="M664 210l72-58 72 58c-6 4-12-2-18 2-7 4-12-2-19 1-8 3-13-3-21 0-7 3-13-2-20 1-8 3-12-3-19 0-6 2-9 0-11-1z"/>
    <circle class="win" cx="736" cy="183" r="7"/>
    <rect class="win" x="694" y="216" width="24" height="20" rx="3"/><rect class="win" x="756" y="216" width="24" height="20" rx="3"/>
    <path class="frame-line" d="M706 216v20M694 226h24M768 216v20M756 226h24"/>
    <path class="door" d="M726 256v-22a10 10 0 0 1 20 0v22z"/>
    ${pine(884, 250, 76)}
    <g class="xmas lights">${lights}</g>
    <g class="washing">${washing}</g>
  </g>
  <g class="xmas snow">${flakes}</g>
</svg></div>`;

// A fir sprig with snowberries: needles fan forward along a curved stem.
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

const wind = `<svg class="wind" viewBox="0 0 200 200" aria-hidden="true" focusable="false"><path d="M-14 84c40-6 74 2 104-2s44-20 34-28-20 2-12 10"/><path d="M-8 126c46 4 90-2 122 4s36 22 22 26-16-8-6-12"/></svg>`;

const header = (active) => `
<header class="topbar">
  <a class="wordmark" href="index.html">${APP_NAME}</a>
  <nav class="topnav" aria-label="Main">
    <a href="index.html" ${active === "family" ? 'aria-current="page"' : ""}>Family</a>
    <a href="my-list.html" ${active === "mine" ? 'aria-current="page"' : ""}>My list</a>
  </nav>
  <span class="me" title="Signed in as Jordan">J</span>
</header>`;

// Each person has a seal: their initial, pressed in ink. Yours is moss; everyone else's is indigo.
const seal = (letter, mine, cls = "") => `<span class="seal ${mine ? "seal-me" : "seal-other"} ${cls}" aria-hidden="true" data-l="${letter}"></span>`;

// ---------- Family home ----------
const TINTS = ["t-sky", "t-sage", "t-peach", "t-lav", "t-sand"];

const person = (m) => {
  const open = m.items - m.claimed;
  const href = m.id === "dee" ? "list-dee.html" : m.me ? "my-list.html" : "#";
  const bits = [];
  if (m.mine) bits.push("Your kid");
  else if (m.managedBy) bits.push(`Kid · ${shortName(m.managedBy)} manages`);
  if (m.byMe) bits.push(`<span class="p-you">${seal("J", true, "seal-xs")}You're giving ${m.byMe}</span>`);
  if (m.fresh) bits.push(`<span class="p-new">${m.fresh} new</span>`);
  let stat;
  if (m.items === 0) stat = `<span class="p-stat p-none">No list yet</span>`;
  else if (open === 0) stat = `<span class="p-stat p-done">${icons.check}All set</span>`;
  else stat = `<span class="p-stat"><b>${open}</b><span>open</span></span>`;
  const data = `data-person ${open > 0 ? "data-needs" : ""} ${m.byMe ? "data-mine" : ""}`;
  return `<li ${data}><a class="person" href="${href}">
    <span class="p-av ${pick(m.id, TINTS)}" aria-hidden="true">${initials(m.name)}</span>
    <span class="p-main"><span class="p-name">${esc(m.name)}</span>${bits.length ? `<span class="p-sub">${bits.join('<span class="sep" aria-hidden="true"> · </span>')}</span>` : ""}</span>
    ${stat}
  </a></li>`;
};

const eventCard = () => `<div class="event">
  <span class="event-ic" aria-hidden="true">${sprig}<span class="ic-base occ-xmas">${icons.gift}</span><svg class="occ-bday" viewBox="0 0 24 24"><path d="M5 20h14v-7H5zM5 15.5c2 1.5 4.5 1.5 7 0s5-1.5 7 0M12 13V9M12 6.5c1-1 1-2 0-3.5-1 1.5-1 2.5 0 3.5z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></span>
  <span class="event-text">
    <b class="occ-xmas">${events.xmas.name}</b><b class="occ-bday">${events.plain.name}</b>
    <span class="occ-xmas">${events.xmas.when} · ${events.xmas.days} days to go</span><span class="occ-bday">${events.plain.when} · ${events.plain.days} days to go</span>
  </span>
  <button class="switch occ-xmas" type="button" data-season-toggle aria-pressed="true"><span class="sw-track" aria-hidden="true"><span class="sw-dot"></span></span><span>Festive touches</span></button>
</div>`;

const picksCard = (g) => `<section class="picks" aria-labelledby="picks-h">
  <div class="picks-head">
    ${seal("J", true, "seal-md")}
    <div><h2 id="picks-h">You're giving ${myPicks.length} gifts</h2><p>to ${g.pickPeople} people · ${usd(g.pickTotal)} so far</p></div>
    <a class="picks-more" href="#">See all<span class="visually-hidden"> your gifts</span></a>
  </div>
  <ul class="picks-list" role="list">${myPicks.map((p) => `<li><span class="pk-title">${esc(p.title)}</span><span class="pk-for">for ${esc(shortName(p.for))}</span><span class="pk-price">${usd(p.price)}</span></li>`).join("")}</ul>
</section>`;

const home = () => {
  const g = groups();
  const mineCount = members.filter((m) => m.byMe).length;
  return page({
    title: `${family.name} family`,
    cls: "home-page",
    body: `${header("family")}
${scene("scene-home")}
<main class="home">
  <div class="home-side">
    <section class="greet">
      <h1>The ${family.name} family</h1>
      <p class="lede">Hi Jordan. ${g.wishing.length} people still have wishes nobody has picked.</p>
      ${eventCard()}
    </section>
    ${picksCard(g)}
    <section class="invite">
      ${kumo("kumo-invite")}
      <div><h2>Someone missing?</h2><p>Send the invite link to the family chat.</p>
      <button class="btn btn-quiet" type="button">${icons.copy}<span>Copy invite link</span></button></div>
    </section>
  </div>
  <div class="home-main">
    <div class="chips" role="group" aria-label="Show">
      <button class="chip" type="button" data-filter="needs" aria-pressed="false">Wishing <span>${g.wishing.length + g.kids.filter((k) => k.items > k.claimed).length}</span></button>
      <button class="chip" type="button" data-filter="mine" aria-pressed="false">From you <span>${mineCount}</span></button>
      <button class="chip" type="button" data-filter="all" aria-pressed="true">Everyone <span>${members.length - 1}</span></button>
    </div>
    <section class="group" data-group><h2 class="group-h">Your kids</h2><ul class="people" role="list">${g.kids.map(person).join("")}</ul></section>
    <section class="group" data-group><h2 class="group-h">Still wishing</h2><ul class="people" role="list">${g.wishing.map(person).join("")}</ul></section>
    <section class="group" data-group><h2 class="group-h">All set for now</h2><ul class="people people-quiet" role="list">${[...g.covered, ...g.none].map(person).join("")}</ul></section>
  </div>
</main>`,
  });
};

// ---------- The bundle tile ----------
const claimLine = (item) =>
  item.claim === "me"
    ? `<span class="t-claim t-me">${seal("J", true, "seal-sm")}Claimed by you</span>`
    : item.claim
    ? `<span class="t-claim t-other">${seal(initials(item.claim), false, "seal-sm")}${esc(shortName(item.claim))} has it</span>`
    : "";

const bundleInner = (item, tagExtra = "", suffix = "") => `
    <span class="cloth" aria-hidden="true"><i class="base"></i><i class="flap f-t"></i><i class="flap f-r"></i><i class="flap f-b"></i><i class="flap f-l"></i></span>
    <span class="inside" aria-hidden="true"><span class="in-store">${esc(item.store)}</span><span class="in-title">${esc(item.title)}</span><span class="in-price">${usd(item.price)}</span></span>
    <span class="knot" aria-hidden="true"><i class="ear ear-l"></i><i class="ear ear-r"></i><i class="nub"></i>${sprig}</span>
    ${wind}
    <span class="tag">${tagExtra}<span class="t-title">${esc(item.title)}</span><span class="t-price">${usd(item.price)}</span>${suffix}</span>`;

const bundle = (owner, item) => {
  const cloth = pick(item.id, CLOTHS);
  const taken = item.claim && item.claim !== "me";
  return `<li class="b-item">
  <button class="bundle ${cloth} ${taken ? "is-taken" : ""}" type="button" ${giftAttrs(item)} data-paper="${cloth}">${bundleInner(item, claimLine(item), giftSuffix(owner))}</button></li>`;
};

const detailDialog = `
<dialog id="gift-detail" class="sheet" aria-labelledby="d-title">
  <div class="sheet-cloth" data-paper-slot="sheet-cloth" aria-hidden="true"></div>
  ${kumo("kumo-peek")}
  <button class="sheet-close" type="button" data-close aria-label="Close">${icons.close}</button>
  <div class="sheet-body">
    <p class="d-store" data-slot="store"></p>
    <h2 id="d-title" class="d-title" data-slot="title"></h2>
    <p class="d-price" data-slot="price"></p>
    <div class="d-note"><span class="d-from">Dee wrote</span><p data-slot="note"></p></div>
    <div class="d-claim" data-claim-slot></div>
    <a class="btn btn-quiet d-link" href="#" target="_blank" rel="noopener noreferrer">${icons.link}<span>View product</span></a>
  </div>
</dialog>
<template id="claim-none"><button class="btn btn-primary" type="button">${icons.gift}<span>I'll give this</span></button><p class="fine">Dee won't see who's giving it.</p></template>
<template id="claim-me"><div class="d-stamp">${seal("J", true, "seal-lg")}<div><p class="d-stamp-h">Claimed by you</p><p class="fine">It's on your list of gifts to give.</p></div></div><button class="btn btn-quiet" type="button">Unclaim</button></template>
<template id="claim-other"><div class="d-stamp">${seal("{initial}", false, "seal-lg")}<div><p class="d-stamp-h">{name} is giving this</p><p class="fine">Already taken care of. Maybe another wish?</p></div></div><button class="btn btn-primary" type="button" disabled>I'll give this</button></template>`;

const viewer = () => {
  const open = deeItems.filter((i) => !i.claim).length;
  const mine = deeItems.filter((i) => i.claim === "me").length;
  return page({
    title: "Aunt Dee's list",
    dialog: true,
    cls: "list-page",
    body: `${header("family")}
<main class="list">
  <a class="back" href="index.html">${icons.back}<span>Family</span></a>
  <section class="list-hero">
    <span class="p-av p-av-lg t-peach" aria-hidden="true">D</span>
    <div>
      <h1>Aunt Dee's list</h1>
      <p class="lede">${deeItems.length} wishes · <b>${open} still open</b> · you're giving ${mine}</p>
    </div>
  </section>
  <ul class="bundles" role="list">${deeItems.map((i) => bundle("Aunt Dee", i)).join("")}</ul>
  <p class="list-foot">${kumo("kumo-foot")}<span>That's everything on Dee's list. Tap a bundle to untie it.</span></p>
</main>`,
  });
};

// ---------- Owner list ----------
const ownCard = (item) => `<li class="own">
  <span class="own-fold ${pick(item.id, CLOTHS)}" aria-hidden="true"></span>
  <div class="own-main">
    <h3 class="own-title">${esc(item.title)}</h3>
    <p class="own-store"><a href="#">${esc(item.store)}</a></p>
    ${item.note ? `<p class="own-note">${esc(item.note)}</p>` : ""}
  </div>
  <p class="own-price">${usd(item.price)}</p>
  <div class="own-actions">
    <a class="btn btn-text" href="edit-item.html">${icons.edit}<span>Edit</span></a>
    <button class="btn btn-text" type="button">${icons.trash}<span>Remove</span></button>
  </div>
</li>`;

const owner = () => page({
  title: "My list",
  cls: "mine-page",
  body: `${header("mine")}
<main class="mine">
  <section class="mine-hero">
    <div>
      <h1>My list</h1>
      <p class="lede">${myItems.length} wishes. Whatever your family picks stays wrapped, even from you.</p>
    </div>
    <a class="btn btn-primary" href="edit-item.html">${icons.plus}<span>Add a wish</span></a>
  </section>
  <ul class="own-list" role="list">${myItems.map(ownCard).join("")}</ul>
</main>`,
});

// ---------- Add / edit ----------
const edit = () => {
  const preview = { id: "d2", title: draftItem.title, price: Number(draftItem.price), store: "rei.com" };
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
        <span class="f-label">Product link</span>
        <span class="f-input f-link">${icons.link}<input type="url" inputmode="url" value="${esc(draftItem.url)}"><button class="f-paste" type="button">${icons.paste}<span>Paste</span></button></span>
        <span class="f-ok">${icons.check}Found it on rei.com</span>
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
        <span class="f-label">A note for whoever gives it <span class="opt">optional</span></span>
        <span class="f-input f-note"><textarea rows="2" maxlength="500">${esc(draftItem.note)}</textarea></span>
      </label>
      <div class="form-actions">
        <a class="btn btn-quiet" href="my-list.html">Cancel</a>
        <button class="btn btn-primary" type="submit">${icons.plus}<span>Add to my list</span></button>
      </div>
    </form>
    <aside class="preview" aria-label="Preview">
      <p class="preview-label">How it will look to your family</p>
      <div class="preview-tile"><div class="bundle ${pick(preview.id, CLOTHS)}">${bundleInner(preview)}</div></div>
    </aside>
  </div>
</main>`,
  });
};

// ---------- Join ----------
const join = () => {
  const people = members.slice(0, 7);
  return page({
    title: `Join the ${family.name} family`,
    cls: "join-page",
    body: `<main class="join">
  <div class="join-art">${scene("scene-join")}</div>
  <section class="join-card">
    ${kumo("kumo-join")}
    <p class="wordmark">${APP_NAME}</p>
    <h1>${family.invitedBy} invited you to the ${family.name} family</h1>
    <ul class="faces" role="list" aria-label="${members.length} people already here">${people.map((m) => `<li class="p-av ${pick(m.id, TINTS)}">${initials(m.name)}</li>`).join("")}<li class="p-av p-more">+${members.length - people.length}</li></ul>
    <p class="lede">${members.length} people already keep their wishlists here. Add yours, peek at theirs, and nobody wraps the same thing twice.</p>
    <button class="btn btn-google" type="button">${icons.google}<span>Continue with Google</span></button>
    <p class="fine">We only use your name and email. Kids don't need an account; a parent adds them.</p>
  </section>
</main>`,
  });
};

// ---------- Unwrap strip ----------
const strip = () => {
  const item = deeItems[5];
  const frame = (p, caption) => `<figure class="frame"><div class="frame-tile"><div class="bundle ${pick(item.id, CLOTHS)} is-unwrapping" data-static style="--freeze:${-p * 600}ms;--play:paused">${bundleInner(item)}</div></div><figcaption>${caption}</figcaption></figure>`;
  return page({
    title: "Unwrap",
    cls: "strip-page",
    body: `<main class="strip">${frame(0.001, "0 ms: tap the bundle")}${frame(0.43, "260 ms: the knot slips, the cloth unfolds")}${frame(0.999, "600 ms: laid open, then the sheet rises")}</main>`,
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
