---
name: Under Wraps
description: A family's wishlists, wrapped in cloth. Who's getting what stays under wraps.
colors:
  snow: "#eef1f6"
  surface: "#ffffff"
  sunk: "#e2e6ee"
  night-ink: "#141a36"
  ink-soft: "#485070"
  line: "#d6dbe7"
  night: "#131a3d"
  berry: "#a3262d"
  pine: "#1f5a41"
  dark-ground: "#0c1024"
  dark-surface: "#161b38"
  dark-sunk: "#0f1430"
  dark-ink: "#eef1f9"
  dark-ink-soft: "#a9b1d0"
  dark-line: "#2b3259"
  dark-berry: "#f08f92"
  dark-pine: "#8fd0ad"
  dye-ai: "#22305f"
  dye-beni: "#a3262d"
  dye-kaki: "#b9482a"
  dye-matsu: "#2c5a49"
  dye-azuki: "#6d3044"
  dye-karashi: "#8c6a1c"
  dye-sumi: "#2d2d34"
  dye-fuji: "#6c5f9c"
  dye-nando: "#2a5460"
typography:
  display:
    fontFamily: "Kaisei Opti, Hiragino Mincho ProN, Georgia, serif"
    fontSize: "clamp(34px, 5vw, 52px)"
    fontWeight: 700
    lineHeight: 1.04
    letterSpacing: "-0.012em"
  headline:
    fontFamily: "Kaisei Opti, Hiragino Mincho ProN, Georgia, serif"
    fontSize: "25px"
    fontWeight: 700
    lineHeight: 1.15
  title:
    fontFamily: "Kaisei Opti, Hiragino Mincho ProN, Georgia, serif"
    fontSize: "21px"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "-0.005em"
  body:
    fontFamily: "Albert Sans, system-ui, sans-serif"
    fontSize: "16px"
    fontWeight: 400
    lineHeight: 1.45
  label:
    fontFamily: "Albert Sans, system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 600
    lineHeight: 1.3
  caption:
    fontFamily: "Albert Sans, system-ui, sans-serif"
    fontSize: "13.5px"
    fontWeight: 500
    lineHeight: 1.4
rounded:
  chip: "7px"
  control: "11px"
  photo: "11px"
  panel: "18px"
  bundle: "18px 18px 26px 26px"
  sheet: "26px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "14px"
  gutter: "18px"
  lg: "30px"
  pile-row: "36px"
  gutter-desktop: "40px"
components:
  button-primary:
    backgroundColor: "{colors.night-ink}"
    textColor: "{colors.surface}"
    typography: "{typography.label}"
    rounded: "{rounded.control}"
    padding: "0 18px"
    height: "46px"
  button-quiet:
    backgroundColor: "transparent"
    textColor: "{colors.night-ink}"
    typography: "{typography.label}"
    rounded: "{rounded.control}"
    padding: "0 18px"
    height: "46px"
  button-on-cloth:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.night-ink}"
    rounded: "{rounded.control}"
    height: "46px"
  input:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.night-ink}"
    typography: "{typography.body}"
    rounded: "{rounded.control}"
    padding: "11px 13px"
    height: "48px"
  segmented:
    backgroundColor: "{colors.sunk}"
    textColor: "{colors.ink-soft}"
    rounded: "12px"
    padding: "4px"
  chip-state:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.night-ink}"
    rounded: "{rounded.chip}"
    padding: "5px 9px"
  chip-state-mine:
    backgroundColor: "{colors.night-ink}"
    textColor: "{colors.surface}"
    rounded: "{rounded.chip}"
    padding: "5px 9px"
  panel:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.panel}"
  wish-bundle:
    rounded: "{rounded.bundle}"
    padding: "10px"
---

# Design System: Under Wraps

## Overview

**Creative North Star: "Their Cloth"**

Every person in the family owns one furoshiki: a pattern in a dye colour. That cloth is their identity everywhere. Their page wears it across the top, their bundle stands in for an avatar, and anything they claim for someone else gets wrapped in it. The app is a quiet snow-coloured room; the cloths bring all the colour.

The wrap is information, not decoration. On a giver's view, how tightly a wish is tied says how spoken-for it is, and whose cloth it wears says who has it. On the owner's view, nothing ever changes: every wish sits open in the owner's own cloth, so the screen cannot leak a claim.

The mood is a good department store's gift counter in December: grown-up, material, calm, a little festive. Approved by Derek on 28 Nov 2026 over three live rounds. He rejected the previous look as juvenile, naming its chunky rounded type, pill buttons and sticker-like cartoon bundles.

**Key Characteristics:**

- One cloth per person, used for their page header, their bundle and everything they claim.
- Wishes are bundles: a cloth mat, a knot on top, the product photo showing through.
- Wrap tightness is the claim state. Owners always see the open state.
- A cool snow ground with night-indigo ink; colour comes from the cloths.
- Soft high-contrast serif headings over a plain, friendly sans.
- A winter layer (snow, a pine sprig tucked beside each knot) that switches off after the season.

## Colors

A cool, wintry neutral room, with nine traditional dye colours carried by the cloths.

### Primary

- **Night Ink** (`night-ink`): all body text and the primary button. In dark mode the primary button flips to `dark-ink` on night.
- **Night** (`night`): the sky behind the family home and sign-in heroes, and the app icon.

### Secondary

- **Berry** (`berry`): the one accent. Top-wish stars, the active phone tab, focus rings, text selection, checked boxes. Never a button fill.

### Tertiary

- **Pine** (`pine`): success text only ("Found it on everlane.com").

### Neutral

- **Snow** (`snow`): the page ground. Cool, never cream.
- **Surface** (`surface`): panels, inputs, the opened-wish sheet.
- **Sunk** (`sunk`): the segmented control track and quiet-button hover.
- **Ink Soft** (`ink-soft`): secondary text. 7:1 on snow.
- **Line** (`line`): hairlines and input borders.

### Dyes

Cloth colours. Each has a lighter pattern-line tint drawn from the same hue (see `mockups/under-wraps-r2/_tools/cloth.mjs`). All are dark enough to carry white text at 4.5:1 once the header wash is applied.

`dye-ai` indigo, `dye-beni` berry red, `dye-kaki` persimmon, `dye-matsu` pine, `dye-azuki` red bean, `dye-karashi` mustard, `dye-sumi` charcoal, `dye-fuji` wisteria, `dye-nando` storeroom teal.

### Named Rules

**The Cloth Carries the Colour Rule.** Chrome is snow, white and night ink. Saturated colour appears only as cloth, plus berry for small accents.

**The Tonal Cloth Rule.** A pattern is drawn in a lighter tint of its own dye, never in white or a second hue. Two-tone cloth reads as fabric; high-contrast cloth reads as a sticker.

## Typography

**Display Font:** Kaisei Opti (with Hiragino Mincho ProN, Georgia)
**Body Font:** Albert Sans (with system-ui)

**Character:** Kaisei Opti is a soft, high-contrast serif with a hand-cut warmth. It is used large and sparingly. Albert Sans does every working job plainly.

### Hierarchy

- **Display** (700, clamp 34–52px, 1.04): one per page, in the cloth header. A person's name, "My list", the family name.
- **Headline** (700, 25px, 1.15): the title of an opened wish.
- **Title** (700, 21px, 1.2): section headings ("Everyone", "Kids") and the wordmark at 19px.
- **Body** (400, 16px, 1.45): everything else. Wish titles are 600 at 15px, clamped to two lines.
- **Label** (600, 15px): buttons, field labels, person names.
- **Caption** (500–600, 12.5–14.5px): state chips, counts, fine print.

### Named Rules

**The Serif Is for Names Rule.** Kaisei Opti sets page titles, section titles, the wordmark and prices in an opened wish. It never sets buttons, labels or body copy.

## Layout

One shell on every page: a cloth header band holding the brand bar, a back link and the page title, then a snow sheet that overlaps the band by 28px with 26px top corners. A control that only some viewers get (the creator's Remove from family) sits across from the back link, in its row, so the title and the pile start at the same place for everyone and the loading skeleton matches them all. A person's name as the title has a box with a minimum height, rounded up to a whole pixel: on a phone two display lines or three lines at the 24px floor, whichever is taller (a typical long name takes three floor lines on a phone narrower than 390px), and one display line on a desktop. A name too long for it is set just small enough to fit, never cut short, so the pile starts in the same place for short and typical long names (up to about "Maximilian Featherstonehaugh-Ellsworth") at every width. The size has a floor, 24px on a phone and 36px on a desktop: a name that would need less wraps onto more lines and the band grows, as it does when a reader sets their own text spacing. Nothing on the band covers the name. The privacy note beside the filter ("Ann can’t see any of the wrapping.") keeps the personal wording and sits the same way in its skeleton: on a phone it always takes its own row under the filter and holds two lines; on a desktop it takes the rest of the filter's row and wraps inside it, never onto a row of its own. A first name too long for two phone lines (over 24 characters) reads "They".

- **Phone (below 900px):** 18px gutters. A fixed four-item tab bar (Family, My list, Shopping, Account) 76px tall. The wish pile is two columns with 36px between rows, leaving room for knots.
- **Desktop (900px and up):** content caps at 1200px with 40px gutters. The tab bar is replaced by links in the brand bar. The pile becomes `repeat(auto-fill, minmax(212px, 1fr))`. The family home gains a 340px sticky right rail. An opened wish is a 460px panel from the right, not a bottom sheet.
- Touch targets are at least 44px. More space above a heading (30px) than below it (12px).

## Elevation & Depth

Depth belongs to the cloth. Panels are nearly flat; bundles are the only objects that sit up off the page.

### Shadow Vocabulary

- **Panel rest** (`0 1px 2px rgb(20 26 60 / .06)`): white panels on snow.
- **Bundle** (`0 14px 22px -14px rgb(20 26 60 / .6), inset 0 -16px 20px -10px rgba(0,0,0,.3), inset 0 1px 0 rgba(255,255,255,.16)`): a wish's cloth mat. The inset darkens the bottom like a full bundle.
- **Knot** (`drop-shadow(0 3px 3px rgba(0,0,0,.34))`): the knot sits above the mat.
- **Fold** (`drop-shadow(0 4px 4px rgba(0,0,0,.42))`): cloth flaps lying over the photo.
- **Sheet** (`0 -20px 50px rgba(8,10,26,.35)`): the opened wish.

## Shapes

Squared-off and calm, with one soft object. Controls are 11px rectangles, never pills. Panels are 18px. State chips are 7px. The bundle is the exception: 18px top corners and 26px bottom corners, so it slumps slightly like a tied cloth. The knot is an ellipse with two leaf-shaped ears.

## Components

### Buttons

- **Shape:** 11px corners, 46px tall, 600 weight. Never fully rounded.
- **Primary:** night ink fill, white text. One per view.
- **Quiet:** transparent with a 1.5px line border; hover fills with sunk.
- **On cloth:** white fill, night ink text, for actions inside a cloth header.
- **Quiet on cloth:** a white 1.5px border, white text and no fill, for an action on a cloth header that shouldn't be its loudest control (the creator's Remove from family). Hover darkens the cloth; it never washes it white.
- **Plain on cloth:** an icon action in white on a cloth (the edit sheet's Close), with the same darkening hover.
- **Hover / active:** primary warms 14% toward berry; press scales to 0.98.

### State chips

White with night ink text for someone else's claim ("Marcus has it"). Night ink with white text and a thin white ring for yours ("Yours", "You + 2 chipping in"). Bought chips lead with a check. Chips sit bottom-left on the bundle.

### Panels and people

People are rows in a white 18px panel, divided by hairlines; two columns on desktop. An odd row out at the end takes the whole last row, so there is never an empty half-cell. Each row: the person's bundle (56px), name, a chevron, and for other members only "7 wishes · 3 still open" plus a "You're getting 2" chip when relevant. The viewer's own row shows only the wish count, "7 wishes", never an open or claimed count. (Kids' rows follow the other-members rule: managers see claims on their kids' lists.) Do not nest panels.

### Inputs

1.5px line border, 11px corners, white, 48px minimum height, berry caret. Labels sit above in 600. Success text is pine with a check.

### Navigation

The brand bar lives inside the cloth header in white: mark, wordmark, then on desktop three links in opaque white (the current one 700 and underlined; no fading or white wash, which would drop white under 4.5:1 on the lightest dyes) and the viewer's bundle in a snow circle. On phone the same destinations are a fixed bottom tab bar; the current tab is berry and 700.

### The wish bundle (signature)

A cloth mat with 10px padding around a square photo window (11px corners), a knot centred on the top edge, title and price below on the page ground.

| State   | Cloth            | Form                                                |
| ------- | ---------------- | --------------------------------------------------- |
| Open    | the list owner's | photo fully showing                                 |
| Chip-in | the starter's    | loose: flaps cover the top corners to 34%           |
| Claimed | the claimer's    | tighter: flaps to 74%                               |
| Bought  | the claimer's    | fully wrapped, crease lines, small tilted photo tag |

**The owner view uses the Open form for every wish, always.** No chip, no flap, no cloth other than the owner's.

**The untie.** Tapping a bundle lifts and fades the knot, folds the flaps away (`clip-path`, 0.5s, `cubic-bezier(.2,.8,.2,1)`), then the wish opens as a sheet after 380ms. Under reduced motion the sheet simply appears.

### Person bundle

A tied bundle in the person's cloth, drawn as SVG (`bundle()` in `cloth.mjs`): body, two fold lines, knot and ears, a soft ground shadow. Used at 34–148px in place of avatars.

### Cloth header

The person's pattern at 3× scale under a wash of their dye (93% → 80% → 86%), so the pattern is tone-on-tone and white text stays above 4.5:1. The family home and sign-in use the night sky instead.

### Winter layer

Seasonal and removable (`setSeason(false)`): slow falling snow on the night-sky heroes, static under reduced motion; a pine sprig with two berries tucked in beside every knot, angled out to the left (Derek tried it standing up through the knot and preferred this); a "27 days to Christmas" line in the brand bar.

### Mark

A flat bundle silhouette: body, knot, two ears. White on night for the app icon (`src/brand/icon.svg`), `currentColor` in the brand bar. The wordmark is "Under Wraps" in Kaisei Opti 700.

## Do's and Don'ts

### Do:

- **Do** give every person exactly one cloth and use it for their header, their bundle and their claims.
- **Do** show the owner every wish in the Open form in their own cloth.
- **Do** pair every claimed wrap state (chip-in, claimed, bought) with a text chip; never rely on the wrap or colour alone. An Open wish on a giver's pile carries no visible chip (as in `giver.html`); its bundle's accessible name still says "Open".
- **Do** keep controls at 11px corners and at least 44px tall.
- **Do** draw patterns in a lighter tint of the same dye.
- **Do** keep the winter layer behind one switch so it leaves cleanly in January.

### Don't:

- **Don't** show an owner any claim signal: no chips, counts, flaps, other people's cloths, or a different animation.
- **Don't** use pill buttons, chunky rounded display type, or big rounded cards; Derek called these juvenile.
- **Don't** draw bundles with white sticker outlines, gloss highlights or candy colours.
- **Don't** use emoji as interface, or stock Tailwind and shadcn defaults.
- **Don't** fill buttons with berry or put saturated colour in the chrome.
- **Don't** use a cream ground; the room is cool snow.
