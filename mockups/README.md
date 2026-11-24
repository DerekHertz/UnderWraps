# gift-app mockups (design exploration, not for merge)

Three visual directions for the design brief in #1, made to pick one before #10 builds the design system.

| Direction | Folder | Tile take |
| --- | --- | --- |
| A. Present Pile | `present-pile/` | Patterned wrapping paper and satin ribbon; the lid lifts off |
| B. Parcel Post | `parcel-post/` | Kraft parcel tied with twine, price as postage; the paper folds open |
| C. Confetti Night | `confetti-night/` | Jewel-tone paper with a tear strip; it tears in two and confetti pops |

Each folder has the same five screens, plus the unwrap strip:

- `index.html`: family home (who still needs gifts)
- `list-dee.html`: Aunt Dee's list as a viewer, with items claimed by you and by others. Click any tile to play the unwrap and open the detail sheet (bottom sheet under 640px).
- `my-list.html`: your own list as the owner (no claim info anywhere)
- `edit-item.html`: add a wish (link, title, price, note)
- `join.html`: joining from an invite link
- `unwrap-strip.html`: three frozen frames of the unwrap
- `screenshots/`: each screen at 390x844 and 1440x900, the detail sheet, and `unwrap-strip.png`

Open the HTML files straight from disk; fonts load from Google Fonts. The fake family lives in `_shared/data.mjs`. After changing a direction's `pages.mjs`, regenerate the HTML with `node mockups/build.mjs`.
