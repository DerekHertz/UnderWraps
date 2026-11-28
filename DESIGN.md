---
name: Under Wraps
description: Family wishlists wrapped in furoshiki cloth, where the surprise stays a secret.
colors:
  oat: "#f6f2ea"
  paper: "#fffdf8"
  ink: "#1f2440"
  ink-soft: "#4c5170"
  line: "#e6ded0"
  line-strong: "#d3c9b8"
  white: "#ffffff"
  cobalt: "#2d4cb3"
  cobalt-deep: "#213a8c"
  cobalt-pale: "#e3e8f8"
  on-cobalt-soft: "#dfe5fb"
  butter: "#f4cb4f"
  tomato: "#e2583e"
  pink: "#f4a9ba"
  mint: "#a6d8c5"
  me-bg: "#ddefd9"
  me-ink: "#24562a"
  other-bg: "#ece6f6"
  other-ink: "#4e3d7a"
  new-bg: "#fde7b0"
  new-ink: "#5d4300"
  disabled-bg: "#e7e2d8"
  disabled-ink: "#5f5a50"
  knot-string: "#8a7a64"
  fir: "#2f5a3d"
  fir-light: "#4f7a52"
typography:
  display:
    fontFamily: "Young Serif, Georgia, serif"
    fontSize: "clamp(34px, 5.4vw, 46px)"
    fontWeight: 400
    lineHeight: 1.08
    letterSpacing: "-0.012em"
  headline:
    fontFamily: "Young Serif, Georgia, serif"
    fontSize: "28px"
    fontWeight: 400
    lineHeight: 1.1
  title:
    fontFamily: "Young Serif, Georgia, serif"
    fontSize: "20px"
    fontWeight: 400
    lineHeight: 1.2
  wordmark:
    fontFamily: "Young Serif, Georgia, serif"
    fontSize: "23px"
    fontWeight: 400
    lineHeight: 1
  price:
    fontFamily: "Young Serif, Georgia, serif"
    fontSize: "19px"
    fontWeight: 400
    lineHeight: 1.15
  body:
    fontFamily: "Atkinson Hyperlegible, system-ui, sans-serif"
    fontSize: "16px"
    fontWeight: 400
    lineHeight: 1.55
  lead:
    fontFamily: "Atkinson Hyperlegible, system-ui, sans-serif"
    fontSize: "17px"
    fontWeight: 400
    lineHeight: 1.55
  label:
    fontFamily: "Atkinson Hyperlegible, system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 700
    lineHeight: 1.25
  meta:
    fontFamily: "Atkinson Hyperlegible, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 700
    lineHeight: 1.2
rounded:
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "22px"
  pill: "999px"
spacing:
  gutter-phone: "16px"
  gutter-laptop: "48px"
  card-pad: "18px"
  sheet-pad: "22px"
  section-gap: "32px"
components:
  button-primary:
    backgroundColor: "{colors.cobalt}"
    textColor: "{colors.white}"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    padding: "0 22px"
    height: "48px"
  button-primary-hover:
    backgroundColor: "{colors.cobalt-deep}"
    textColor: "{colors.white}"
  button-primary-disabled:
    backgroundColor: "{colors.disabled-bg}"
    textColor: "{colors.disabled-ink}"
  button-secondary:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.pill}"
    padding: "0 22px"
    height: "48px"
  button-secondary-hover:
    backgroundColor: "{colors.oat}"
  button-ghost:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
    rounded: "{rounded.pill}"
    padding: "0 12px"
    height: "44px"
  input:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    padding: "0 12px"
    height: "48px"
  card:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.lg}"
    padding: "18px"
  chip-claimed-mine:
    backgroundColor: "{colors.me-bg}"
    textColor: "{colors.me-ink}"
    typography: "{typography.meta}"
    rounded: "{rounded.pill}"
    padding: "3px 9px 3px 6px"
  chip-claimed-other:
    backgroundColor: "{colors.other-bg}"
    textColor: "{colors.other-ink}"
    typography: "{typography.meta}"
    rounded: "{rounded.pill}"
    padding: "3px 9px 3px 6px"
  badge-new:
    backgroundColor: "{colors.new-bg}"
    textColor: "{colors.new-ink}"
    rounded: "{rounded.pill}"
  nav-item-current:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.pill}"
    height: "44px"
  nav-item:
    backgroundColor: "transparent"
    textColor: "{colors.ink-soft}"
    rounded: "{rounded.pill}"
    height: "44px"
  sheet:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.xl}"
    width: "480px"
  invite-panel:
    backgroundColor: "{colors.cobalt-pale}"
    textColor: "{colors.ink}"
    rounded: "{rounded.lg}"
    padding: "18px"
  event-banner:
    backgroundColor: "{colors.cobalt}"
    textColor: "{colors.white}"
---

# Design System: Under Wraps

## Overview

**Creative North Star: "The Present Pile"**

Under Wraps looks like a family's gifts heaped on a kitchen table the week before the holiday: oat paper, cobalt ink, and presents wrapped Japanese-style in patterned cloth (furoshiki), each with a paper tag hanging from its knot. The cloth is the joy; the paper is where the words live. A wish on someone else's list is a bundle you untie to open, and what you can see on it is exactly what the secret allows.

The base world is occasion-neutral (birthdays, Hanukkah, weddings, Diwali all fit), warm and a little playful, and dense enough that a family of twenty reads at a glance. Christmas is an opt-in layer of string lights, fir sprigs and a white glow that one attribute turns off, never part of the base. Everything is built for the whole table, from teenagers to Grandma Ruth: Atkinson Hyperlegible for every sentence, 44px targets, AA contrast on every text pair, and motion that steps aside under reduced motion.

This file documents the system as built (approved as "A + furoshiki" in issue #1, mockups on branch `design/mockups-r3`). The tokens live in `src/ui/theme.css`; the cloth, tile, pile and avatar in `src/ui/furoshiki.css`; the sheet in `src/ui/sheet.css`; the Christmas layer in `src/ui/season.css`; the mark and app icons in `src/brand/`.

**Key Characteristics:**

- Oat page, paper cards and tags, cobalt as the one voice for action and brand.
- Six cloth patterns in butter, tomato, pink, mint and cobalt carry the colour; text never sits on cloth.
- Young Serif for display (headings, prices, the wordmark, initials); Atkinson Hyperlegible for everything read.
- Solid "shelf" shadows on buttons and tags, soft pools under bundles; no glassmorphism, no gradients as decoration.
- The untie: a 600ms unwrap that opens a gift into its detail sheet.
- A switchable Christmas layer (`html[data-season="xmas"]`) that the base never depends on.

## Colors

A warm oat-and-paper ground, one confident cobalt, and a handful of cloth colours that only ever dress the furoshiki.

### Primary

- **Present Cobalt** (#2d4cb3): primary buttons, links, prices, the wordmark, the focus ring, the event banner, the avatar initial disc and every app icon's ground. White on it is 7.5:1; it on paper is 7.4:1.
- **Shelf Cobalt** (#213a8c): primary hover and the solid 3px shelf under every primary button.
- **Cobalt Wash** (#e3e8f8): the invite panel, the Paste button and round icon buttons. Cobalt Mist (#dfe5fb) is secondary text on cobalt (the event banner's date).

### Secondary (cloth only)

- **Butter** (#f4cb4f), **Tomato** (#e2583e), **Blossom Pink** (#f4a9ba), **Sea Mint** (#a6d8c5): the furoshiki cloths, the note box's accent bar and the mark. Never text, never a text background.

### Neutral

- **Oat** (#f6f2ea): the page, the browser and status bar (`theme_color`), the splash screen.
- **Paper** (#fffdf8): cards, gift tags, sheets, inputs.
- **Indigo Ink** (#1f2440): body and headings (14.9:1 on paper). **Soft Ink** (#4c5170): secondary text (7.6:1 on paper).
- **Rule** (#e6ded0) and **Rule Strong** (#d3c9b8): dividers, and input and chip borders.
- **Knot String** (#8a7a64): the string from knot to tag.

### State

- **Yours** (#ddefd9 / #24562a): "Claimed by you", "Bought by you", "You're getting 2".
- **Someone else's** (#ece6f6 / #4e3d7a): "{Name} is getting it".
- **New** (#fde7b0 / #5d4300): the "2 new" badge, and the sign-in error.
- **Disabled** (#e7e2d8 / #5f5a50): a disabled primary button (5.3:1).

### Named Rules

**The Cloth Carries Colour Rule.** Butter, tomato, pink and mint appear only as cloth, the mark and decoration. Copy always sits on paper, oat or cobalt; `src/ui/tokens.test.ts` checks every text pair at AA.

**The One Voice Rule.** Cobalt is the only accent for action. A screen has one primary (cobalt) button; everything else is a secondary paper pill with an ink border or a ghost.

## Typography

**Display Font:** Young Serif 400 (with Georgia, serif)
**Body Font:** Atkinson Hyperlegible 400 and 700, plus italic for notes (with system-ui, sans-serif)

**Character:** a soft, slightly old-fashioned serif that feels like a hand-lettered gift tag, paired with a sans designed for low-vision readers. The serif decorates; the sans informs.

### Hierarchy

- **Display** (400, clamp(34px, 5.4vw, 46px), 1.08, −0.012em): the page h1 ("The Whitfield family", "Aunt Dee's list").
- **Headline** (400, 28px, 1.1): sheet and dialog headings (`text-sheet-title`). The wish detail title is 27px, the detail price 25px.
- **Title** (400, 20px, 1.2): section headings ("Everyone", "Someone missing?") and empty-state titles.
- **Wordmark** (400, 23px, 1): "Under Wraps" in the header, in cobalt, beside the mark.
- **Price** (400, 19px, 1.15): the price on a gift tag, in cobalt (soft ink once someone else claimed it).
- **Lead** (400, 17px, 1.55): the line under an h1.
- **Body** (400, 16px, 1.55): everything else. Never under 16px for sentences on a phone.
- **Label** (700, 15px, 1.25): buttons, nav, form labels, tile titles.
- **Meta** (700, 13px, 1.2): chips and counts only.

### Named Rules

**The Sixteen Floor Rule.** Sentences are 16px or larger. 13px exists only for chips and meta counts, and is always bold.

**The Sentence Case Rule.** Every heading, button and label is sentence case. Microcopy is plain first and playful second ("I'll get this", "Ruth is getting it", "Nothing to unwrap here").

## Layout

Phone-first, with one switch at 900px (`laptop`) and the sheet becoming a dialog at 640px. Pages sit in a centred column (max 1240px for the family home, 1120px for the welcome screens, 760px and 640px for forms) with a 16px gutter on phones and 48px on laptops.

- **Header:** 60px tall on phones, 72px on laptops: the logo on the left, the main nav and the account link on the right. Under 480px only the mark shows (the name stays in the link's accessible name), so the bar holds one line down to 375px. The Christmas string lights hang beneath it.
- **Family home:** members and kids as rows with a mini bundle avatar; on laptops a two-column grid beside a 340px invite panel.
- **The pile:** a dense grid of wrapped gifts. Phones: 2 columns, 62px rows, gaps 20px/14px. Laptops: 5 columns, 84px rows, gaps 30px/26px. Size follows price: small under $30, medium $30–99, large ($100 and up) spans two columns. Every third tile tilts −1.4°, every 3n+1 tilts +1°, so it reads as a heap.
- **Welcome screens** (sign-in, start a family, invite): a heap of four bundles above (phone) or beside (laptop) one paper card.

No horizontal scroll at any width; every e2e and verify step checks it.

## Elevation & Depth

Depth is tactile and solid: paper sits on a thin rule with a soft fall-off, buttons stand on a hard shelf, and cloth bundles cast a blurred warm pool. Nothing floats on glass.

### Shadow Vocabulary

- **Card** (`0 1px 0 #e6ded0, 0 10px 22px -18px rgb(31 36 64 / .5)`): cards, the welcome card, owner wish cards.
- **Pop** (`0 30px 60px -20px rgb(31 36 64 / .55)`): the sheet, dialog and editor.
- **Shelf** (`0 3px 0 #213a8c`): primary buttons. The Google button uses the same shelf in ink.
- **Float** (`0 2px 6px rgb(31 36 64 / .18)`): round buttons floating on cloth (the sheet's close).
- **Tag** (`drop-shadow(0 2px 0 rgb(31 36 64 / .14))`): hanging gift tags.
- **Knot** (`drop-shadow(0 3px 2px rgb(40 28 16 / .28))`): knots.
- **Bundle pool**: a blurred `rgb(70 56 36 / .3)` ellipse 8px under each bundle.

### Named Rules

**The Shelf Rule.** Things you press stand on a solid, unblurred shelf. Blur is for cloth and paper resting, never for controls.

## Shapes

Soft and hand-made. Radii come from five steps: 8px (small chips, Paste), 12px (inputs, tiles, the wish card), 16px (cards, picks, the invite panel), 22px (sheet, dialog, editor, welcome card) and pill (buttons, nav items, filter and claim chips).

The furoshiki is the signature silhouette: a pouch whose top corners gather up (radii 0.56k/0.48k at the top, 0.3k/0.26k at the bottom, scaled from the knot size `--k`), two petal-shaped ears tilted ±24°, and a nub with two creases. Gift tags have cut top corners and a punched hole and hang at −1°. The empty state shows an untied cloth laid flat, turned 45°.

The mark (`src/brand/mark.ts`) is that same bundle in the lattice cloth. At 16–32px it drops the lattice for one tomato ribbon cross and a tomato nub, sitting on whole pixels, so it reads as a wrapped present in a browser tab.

## Components

### Buttons

- **Shape:** full pill (999px), 2px border, bold label, an optional leading icon 8px from the words.
- **Primary:** cobalt with white text on a 3px Shelf Cobalt shelf; 48px tall with 22px sides (`sm`: 44px, 12px sides, 15px text). Hover deepens to Shelf Cobalt. Disabled goes flat Disabled grey with no shelf.
- **Secondary:** paper with an ink border and ink text; hover fills with oat. The Google sign-in button is a secondary pill 54px tall on an ink shelf.
- **Ghost:** no border or fill; hover tints with 6% ink. Used for Sign out and quiet actions.
- **Focus:** every control shows a 3px cobalt outline 3px out.

### Chips

- **Claim chips:** a filled pill with an icon and words, never colour alone. Yours is green with a check ("Claimed by you"); someone else's is lilac with a gift ("Ruth is getting it"). 13px bold on tiles, 15px in the detail.
- **New badge:** butter-cream pill, "2 new".
- **Owner view:** no chip, no desaturation, no hint of any claim. Ever.

### Cards / Containers

- **Corner Style:** 16px; sheets and the welcome card 22px.
- **Background:** paper on oat; the invite panel is Cobalt Wash.
- **Shadow Strategy:** Card (see Elevation).
- **Border:** none; the shadow's 1px rule does the edge.
- **Owner wish cards:** plain cards with a 10px cloth strip down the left edge. Your own wishes are never wrapped: you know what's in them.

### Inputs / Fields

- **Style:** paper, 2px Rule Strong border, 12px radius, 48px tall.
- **Focus:** the 3px cobalt focus ring.
- **Error:** a New-coloured note with `role="alert"`, in words.

### Navigation

- **Style:** pill links, 44px tall, bold 16px. The current page is a paper pill on a 1px rule in ink; the others are soft ink on oat. The account link is the person's initial in a cobalt disc, with "Account" beside it from 640px.
- **Logo:** the mark (36px, 40px on laptops) plus "Under Wraps" in Young Serif cobalt, one link home.

### Sheet

A native `<dialog>`: a bottom sheet under 640px, a centred 480px dialog above, paper with the Pop shadow and a scrim of `rgb(31 36 64 / .45)`. A wish detail opens with a 56px band of its own cloth and a scalloped edge. It slides up (phone) or fades and rises 16px (laptop) over 280ms.

### Furoshiki tile (signature)

A `<button>` holding a cloth (a base plus four corner flaps clipped to the pouch), a knot (two ears and a nub), and a string down to a hanging paper tag with the claim chip, the title (three lines at most) and the price. Its name is the tag text plus ". A gift on {owner}'s list". Six cloths are picked from the wish's id:

| Cloth   | Pattern        | Colours                  |
| ------- | -------------- | ------------------------ |
| wave    | seigaiha waves | cobalt on oat            |
| shibori | rings          | oat and butter on tomato |
| lattice | lattice        | tomato and oat on butter |
| cloud   | cloud scroll   | cobalt on mint           |
| kasuri  | broken stripes | oat and tomato on pink   |
| rings   | rings          | pink and butter on ink   |

Claimed by someone else, the cloth and knot desaturate (`saturate(.2) brightness(1.1) contrast(.85)`) and the price turns soft ink.

**The untie (600ms):** the ears slip down and out and the tag falls away (0–230ms), two cobalt breath strokes curl past (100–600ms), the four corners fall open one after another on `ease-fold` (110–575ms), and the wish card fades up onto the open cloth (180–600ms). The tile scales to 1.04 while the rest of the pile fades to 45% and 50% saturation; then the detail sheet opens. Hover lifts a tile 4px over 250ms on `ease-out`.

**Reduced motion:** no untie, no hover lift, no pile fade; the detail appears with a 120ms opacity fade and the lights hold still. No motion ever blocks a tap.

Motion tokens: `ease-out` cubic-bezier(.3,.7,.2,1), `ease-fold` cubic-bezier(.5,.05,.25,1), `ease-pop` cubic-bezier(.3,1.5,.5,1); 600ms unwrap, 280ms sheet, 250ms hover, 120ms reduced.

### Mini bundle

The family avatar: a 42×34px pouch (64×52px large) in the person's cloth, two ears, a nub and a round paper sticker with their initial in Young Serif. Decorative; the name is always written beside it.

### Christmas layer

Everything seasonal carries `.xmas` and is removed by `html:not([data-season="xmas"]) .xmas { display: none }`. On: pastel string lights under the header (butter, pink, mint and periwinkle bulbs with a soft glow and a 2.4s twinkle), a white radial glow at the top of the page, a fir sprig with two white berries tucked into every knot, and the event banner reading "Christmas 2026 · Friday, Dec 25 · 31 days". Off: the same UI without any of it, and the banner names the next occasion. The "Festive touches" switch sets it, before paint.

## Do's and Don'ts

### Do:

- **Do** take every colour, radius, shadow and easing from `src/ui/theme.css`. Add a token there before using a new value.
- **Do** keep copy on paper, oat or cobalt, and check new text pairs in `src/ui/tokens.test.ts` (4.5:1 or better).
- **Do** give every control a 44px target and the 3px cobalt focus ring.
- **Do** say claims in words plus an icon plus a filled chip ("Ruth is getting it"), never colour alone.
- **Do** put seasonal decoration behind `.xmas` and copy behind `data-season-only`, so the base works for any occasion.
- **Do** honour `prefers-reduced-motion`: replace movement with a 120ms fade.
- **Do** draw any new brand use from `src/brand/mark.ts` and rerun `pnpm brand:assets`.

### Don't:

- **Don't** show the list owner anything about claims: no chip, count, desaturation, animation or hint. The secret is sacred.
- **Don't** put text on cloth, or use butter, tomato, pink or mint as a text colour.
- **Don't** use ad-hoc hex in components, or Tailwind's default palette (it is cleared).
- **Don't** add a second accent colour for actions; cobalt is the one voice.
- **Don't** set sentences below 16px, or use 13px for anything but chips and meta.
- **Don't** blur the shadow under a button; controls stand on a solid shelf.
- **Don't** put Christmas motifs in the base, or let motion block a tap.
