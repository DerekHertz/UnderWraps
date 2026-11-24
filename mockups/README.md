# gift-app mockups, round 3 (design exploration, not for merge)

Three visual directions for the design brief in #1, made to pick one before #10 builds the design system.
Round 1 (A, B, C) lives on `design/mockups`. Round 2 drops B, iterates A and C, and adds D.
Round 3 is the **final direction**, `final-a-furoshiki/`: A for everything, with D's cloth-wrapped presents and untie animation.
The design tokens it uses are written up in issue #1.

| Direction | Folder | Tile take |
| --- | --- | --- |
| A. Present Pile | `present-pile/` | Mixed papers, ribbon and bow, a hanging gift tag. Bow pops, lid lifts, tissue blooms, the wish rises out of the box |
| C. Confetti Night | `confetti-night/` | Jewel-tone paper on a plum night with a tear strip. It zips, tears in two, and confetti bursts past the tile |
| **Final: A + furoshiki** | `final-a-furoshiki/` | A's pile, palette, type and hanging tags; each gift is a furoshiki cloth in A's colours (six patterns), sized by price. The knot slips, the four corners fall open, the wish sits on the cloth |
| D. Furoshiki | `furoshiki/` | A painted cottage world; gifts wrapped in patterned cloth with a knot on top. The knot slips and the four corners fall open |

Each folder has the same five screens, plus the unwrap strip:

- `index.html`: family home (who still needs gifts, what you're giving, filters for 14-20 people)
- `list-dee.html`: Aunt Dee's list as a viewer, with items claimed by you and by others. Click any tile to play the unwrap and open the detail sheet (bottom sheet under 640px).
- `my-list.html`: your own list as the owner (no claim info anywhere)
- `edit-item.html`: add a wish (pasted link, title, price, note)
- `join.html`: joining from an invite link
- `unwrap-strip.html`: three frozen frames of the unwrap
- `screenshots/`: each screen at 390x844 and 1440x900, the detail sheet, `unwrap-strip.png`, and `home-phone-plain.png`

## Seasonal layer

Every page opens with festive touches on (Christmas 2026: lights, fir sprigs, snow). Add `?season=off` to any URL
to see the plain base, shown with the next occasion (Maya's birthday). The toggle on the family home flips the
festive touches live. Everything seasonal is marked `.xmas` and hidden by `_shared/season.css`, so the base never
depends on it.

## Scripts

```sh
node mockups/build.mjs    # regenerate HTML from each direction's pages.mjs (DIRS=furoshiki to build one)
node mockups/shoot.mjs    # regenerate screenshots (Playwright + Chromium; PLAYWRIGHT_DIR if not resolvable)
node mockups/check.mjs    # axe-core contrast/serious rules on every page, seasons on and off, both sizes,
                          # no horizontal scroll, and reduced motion skips the unwrap (AXE_PATH if needed)
```

Open the HTML files straight from disk; fonts load from Google Fonts. The fake family lives in `_shared/data.mjs`.
