# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Large extended families (the first real one is about 12 adults and 8 kids) coordinating gifts for a holiday or birthday season. Adults keep their own wishlist and the lists of kids they manage. As givers, they browse everyone else's lists to pick, claim and buy gifts. Ages and comfort with tech vary widely, from teenagers to grandparents. Phone and desktop get equal use: people add wishes from a phone while shopping or scrolling, and plan and buy from a laptop.

Today it is one invite-only family. The goal is to open it to any family later, so a stranger landing on it cold should understand it without help.

## Product Purpose

Under Wraps keeps a family's wishlists in one place and lets everyone except the recipient see who is getting what. That ends duplicate gifts and the group-text "who's getting Grandma the scarf?" scramble, and keeps the surprise intact. Success means everyone on the list gets something they wanted, nobody buys the same thing twice, and the recipient never sees a spoiler.

## Positioning

The secret list. Claims, bought state, chip-in groups and contributor names are stripped out on the server before the list owner's view is built, so an owner can't see them even through dev tools. Givers coordinate openly with each other while the recipient sees only their own wishes. One family space holds everyone: adults, kids managed by their parents, and group gifts where several people chip in.

## Operating Context

- Each family joins through one invite link (Google sign-in). The family creator can remove members. Anyone can leave, and the last adult can delete the family.
- Wishes are added by pasting a product link. The app fills in the name, price and picture. Several links can also be pasted at once, and each draft is approved separately. Android uses the share sheet; iPhone uses a Shortcut.
- Givers claim a wish, mark it bought, or start or join a group gift with no amounts. The My shopping list page collects everything a giver has claimed.
- A wish can be marked Top wish. Parents edit their kids' lists.
- Use peaks between Thanksgiving and Christmas, with birthdays through the rest of the year.

## Capabilities and Constraints

- Next.js 16 App Router, Tailwind 4, Auth.js Google sign-in, Postgres. Deployed on Vercel at https://underwraps-family.vercel.app.
- Claim redaction is a hard rule. No UI may show claim data to a list's owner, and that includes counts, hints and animations that would give it away.
- Existing manifest (`src/app/manifest.ts`) and app icons, all drawn from one source, the approved bundle silhouette (`src/brand/icon.svg`, `pnpm brand:icons`). The app is already a share target on Android.
- Undecided: whether there will be a public landing page, onboarding for new families, a custom domain, or native store apps. The family agent (M3, #60) is still waiting on decisions.

## Brand Commitments

- Name: **Under Wraps**, chosen Nov 27, 2026. It covers both halves of the product: wrapping gifts and keeping secrets. The name lives in `APP_NAME` (`src/config/app.ts`); the repo, package and Vercel project keep `gift-app`.
- Voice: festive. It celebrates and has fun with the secret-keeping, but stays plain enough for a grandparent to finish any task without reading twice.
- Visual direction: "Their Cloth", approved by Derek on Nov 28, 2026. The furoshiki is the brand idea: each person has one cloth, wishes are bundles, and they untie when opened. See `DESIGN.md` and `mockups/under-wraps-r2/`.

## Evidence on Hand

- A live production app used by one real family. The demo seed holds fake data only (`README.md`).
- No testimonials, user counts, press or reviews exist. Don't invent any.

## Product Principles

1. The secret is sacred. Anything that could hint at a claim to the recipient is a bug, however small.
2. Adding a wish costs one paste. Every extra field or step loses relatives.
3. Coordination beats commerce. The app helps a family agree; it never pushes products, ads or affiliate links.
4. Readable by everyone at the table. Large tap targets, plain words and no hidden gestures, at every age.
5. Festive, never in the way. Celebration lives in the details and the season, not in steps or delays.

## Accessibility & Inclusion

Wide age range, including older relatives. Meet WCAG 2.2 AA: contrast, focus visible on every control, at least 44px touch targets, and reduced motion respected (the furoshiki unwrap included). The app works at 375px wide and on desktop.
