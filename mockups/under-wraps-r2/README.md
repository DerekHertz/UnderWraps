# Under Wraps r2: "Their Cloth"

The approved redesign direction (Derek, 28 Nov 2026). The furoshiki is back at the centre, redrawn as tonal dyed cloth. The system is written up in [`DESIGN.md`](../../DESIGN.md).

Open any page from disk. Each one is a single responsive file: resize to 390 wide for phone, 1440 for desktop, and switch your OS theme for dark mode.

| Page                         | What it shows                                                                                                        |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| [`home.html`](home.html)     | Family home: everyone as bundles, your shopping summary, snow                                                        |
| [`giver.html`](giver.html)   | Ruth's list as a giver: open, chip-in, claimed and bought. Tap a bundle to untie it. `giver.html#open` starts opened |
| [`owner.html`](owner.html)   | My list as its owner. No claim data in any form                                                                      |
| [`add.html`](add.html)       | Add a wish from a pasted link                                                                                        |
| [`signin.html`](signin.html) | Sign-in from an invite                                                                                               |
| [`logo.html`](logo.html)     | The three icon options. Derek picked 3, the silhouette, now `src/brand/icon.svg`                                     |

You are signed in as Maya Castellano. The family and products are fake. Photos are Unsplash placeholders (`_shared/img/SOURCES.md`).

## Rebuilding

The HTML is generated, so edit the tools and rebuild rather than editing pages by hand.

```sh
node mockups/under-wraps-r2/_tools/build.mjs
node mockups/under-wraps-r2/_tools/shoot.mjs <outDir> home giver "giver#open" owner add signin logo --dark
```

- `_tools/cloth.mjs`: dyes, patterns, the knot, the bundle, the winter sprig.
- `_tools/css.mjs`: the shared stylesheet and tokens.
- `_tools/build.mjs`: the pages and the icon SVGs.
- `_tools/shoot.mjs`: screenshots at 390×844 and 1440×900 (needs the repo's Playwright).

`shots/` holds a few reference screenshots only.
