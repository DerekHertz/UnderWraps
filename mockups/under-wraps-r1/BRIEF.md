# Under Wraps redesign, round 1: shared brief

Static mockups only. Product truth lives in `PRODUCT.md`. The current UI (issue #1, "A + furoshiki") is evidence and anti-reference: Derek calls it juvenile. These three directions each replace it whole.

## Files per direction (`mockups/under-wraps-r1/<slug>/`)

| File | Screen |
| --- | --- |
| `index.html` | System sheet: logo + app icon, type specimen, palette light and dark with contrast ratios, buttons, inputs, cards, status chips/tickets, icons, motion note, secret + season treatment |
| `home.html` | (a) Family home |
| `giver.html` | (b) Ruth's list, seen by Maya as a giver: claimed by someone, claimed by you, bought, a chip-in group gift, available |
| `owner.html` | (c) Maya's own list as owner. NO claim info of any kind: no counts, badges, dimming, ordering hints |
| `add.html` | (d) Add a wish: pasted link, autofilled photo/name/price, Top wish toggle |
| `landing.html` | (e) Sign-in / landing hero for a stranger |

Each screen is ONE responsive file: it is shot at 390x844 and 1440x900. Desktop uses the width (rails, multi-column, detail panes), never a stretched phone column. Dark mode via `@media (prefers-color-scheme: dark)` tokens in every file (the shooter captures some screens dark).

Rules: inline `<style>` only, Google Fonts `<link>` only, no JS needed (tiny inline JS allowed but nothing fetched), SVG icons authored inline (one stroke weight), no emoji, no unicode glyphs as icons. Product photos: `../_shared/img/<name>.jpg` (stock stand-ins). WCAG 2.2 AA contrast, 44px minimum targets, visible focus styles, reduced motion respected. No kicker/eyebrow labels above headings. No one-sided accent bars on rounded boxes. No gradient text. No hard offset shadows. No same-size icon+heading+text card grids.

## Fake family: the Castellanos (viewer is Maya)

Season: Christmas 2026. Today is Fri Nov 27, 2026: 28 days to Dec 25.

| Member | Kind | Wishes | Notes |
| --- | --- | --- | --- |
| Maya Castellano | adult (you) | 7 | Home row reads "My list" |
| Daniel Castellano | adult | 8 | Maya's husband |
| Ruth Castellano | adult | 7 | Grandma |
| Tom Castellano | adult | 5 | Grandpa |
| Priya Shah | adult | 9 | Daniel's sister |
| Sam Shah | adult | 4 | Priya's husband |
| Elena Ortiz | adult | 6 | Aunt |
| Marcus Bell | adult | 3 | Cousin |
| Leo Castellano | kid, 8 | 11 | Managed by you and Daniel |
| June Castellano | kid, 5 | 6 | Managed by you and Daniel |
| Arjun Shah | kid, 11 | 10 | Managed by Priya and Sam |

Giver-visible home extras (never about Maya's own list): "You're getting 4 gifts for 3 people", per-member "You: 2" where Maya has claimed. Maya has claimed: Ruth 2 (AeroGarden, chip-in Dutch oven), Tom 1 (Filson wool cap), Arjun 1 (LEGO Technic). Everyone else's list may show "3 of 9 claimed" style counts on home for givers. Kids Maya manages (Leo, June): show "You manage" and no claim counts.

Invite: "Someone missing? Send the family invite link." Shopping list: "My shopping list" (4 items, 1 bought).

### (b) Ruth Castellano's list, as giver Maya

Header: Ruth Castellano, 7 wishes, "Updated Nov 24". Note to givers from Ruth is not a thing; per-wish notes are.

1. **Le Creuset Signature Round Dutch Oven, 5.5 qt** — Sea Salt — $420.00 — lecreuset.com — TOP WISH — Group gift: "Chipping in: You, Daniel, Elena" (3 people, NO amounts ever). Actions: Leave group. Photo `dutch-oven.jpg`.
2. **Kindle Paperwhite Signature Edition, 32 GB** — $189.99 — amazon.com — Claimed by Marcus. Photo `ereader.jpg`.
3. **Barefoot Dreams CozyChic Throw** — Stone — $147.00 — nordstrom.com — Bought by Priya. Photo `throw.jpg`.
4. **AeroGarden Harvest Elite** — $164.95 — target.com — Claimed by you. Actions: Mark bought, Unclaim. Photo `herb-garden.jpg`.
5. **Brooklinen Super-Plush Robe** — size M, "the grey one" (note) — $98.00 — brooklinen.com — Available. Actions: I'll get this, Start a group gift. Photo `robe.jpg`.
6. **Heirloom Tomato Seed Collection, 12 varieties** — $34.95 — burpee.com — Available. Photo `seeds.jpg`.
7. **Persuasion, Penguin Clothbound Classics** — $22.00 — bookshop.org — Available. Photo `book.jpg`.

Filters: All 7 · Available 3 · Claimed 3 · Bought 1.

### (c) Maya's own list, as owner

1. **Aesop Resurrection Aromatique Hand Balm, 500 mL** — $69.00 — aesop.com — TOP WISH — `hand-balm.jpg`
2. **Ember Mug 2, 14 oz** — Sage — $149.95 — ember.com — `mug.jpg`
3. **Hario V60 Buono Drip Kettle** — $40.00 — hario-usa.com — note "Stovetop one, not electric" — `kettle.jpg`
4. **Patagonia Better Sweater 1/4-Zip** — size S, Oatmeal Heather — $139.00 — patagonia.com — `sweater.jpg`
5. **Diptyque Baies Candle, 190 g** — $78.00 — diptyqueparis.com — `candle.jpg`
6. **Moleskine 2027 Weekly Planner, Large** — $32.95 — moleskine.com — `planner.jpg`
7. **Bose QuietComfort Ultra Earbuds** — $299.00 — bose.com — `earbuds.jpg`

Owner actions: Add a wish, Edit, Remove, mark/unmark Top wish, Share list. The one secret line, plainly: "Your family can see who's getting what. You can't, so it stays a surprise." Also links to the kids Maya manages (Leo, June).

### (d) Add a wish

Pasted link: `https://www.hydroflask.com/32-oz-wide-mouth-with-flex-straw-cap?color=Rain`. Autofilled: photo `water-bottle.jpg`, name "Hydro Flask 32 oz Wide Mouth with Flex Straw Cap", price $44.95, store hydroflask.com, editable fields, optional note ("Rain colour please"), Top wish toggle (on/off visible), "Add to my list" primary, "Paste several links" secondary path. Show the "Filled in from hydroflask.com" success state. Adding for: Me / Leo / June selector (Maya manages kids).

### (e) Landing / sign-in

For a stranger arriving cold: what it is in one line ("The family wishlist with a secret"), the mechanism demonstrated (one wish shown as the giver sees it vs. as the recipient sees it), "Continue with Google" (real Google G mark drawn in SVG), "Got an invite link? Open it and sign in." No testimonials, user counts, press, pricing, or invented claims.

## The three directions

1. `claim-check` — **Claim Check**: premium utility. Archivo (variable width axis) only; graphite neutrals + one ruby accent; dense, table-precise. Signature: every claim is a numbered, perforated claim-ticket stub on the wish row's edge.
2. `stationers` — **Stationers**: engraved correspondence. Bodoni Moda + Hanken Grotesk; Nile-blue card stock + navy ink. Signature: giver-only info printed under a security-envelope tint band, "Sealed from Ruth".
3. `boutique` — **Evergreen**: grown-up holiday boutique. Gloock + Schibsted Grotesk; evergreen + midnight + brass, oxblood only on the wax seal. Signature: claimed gifts wear a brass ribbon across the photo corner; bought gifts carry a small wax seal.
