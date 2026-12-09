---
name: verify-gift-app
description: Use for local UI verification and visible-state checks in Under Wraps.
---

# UI verification judgment

<!-- rule: ui-verify-surface = local -->

<!-- rule: verify-users = example-test -->

<!-- rule: checks-use-disposable-data = local -->

Use fake `@example.test` users and disposable local data, never a deployed app.

<!-- rule: verify-port = 3200 -->

<!-- rule: e2e-ports = 3100-3103 -->

<!-- rule: verify-server = one-per-checkout -->

<!-- rule: verify-stop = pid-not-name -->

`pnpm verify` serves on `VERIFY_PORT` (default 3200); ports 3100, 3101, 3102 and 3103 belong to `pnpm test:e2e` (production build, test sign-in dev server, signed-in production build, family-cap production build). Run one verification server per checkout and drive only the server the run started. Stop an owned leftover by its identified process ID, never by process name.

<!-- rule: verify-drive = real-ui -->

<!-- rule: verify-shortcuts = test-sign-in-and-my-claims -->

<!-- rule: verify-steps = never-weaken -->

Drive the real UI and assert the resulting state; test-only sign-in and `/test/my-claims` are the existing approved shortcuts. Other test-only routes supply evidence, not substitutes for the user action being claimed. Never weaken a step to make it pass.

<!-- rule: report-results = observed-only -->

The executable [manifest](../../../verify/manifest.ts) and [journey](../../../verify/journey.spec.ts) define the verification flow. Report observations separately from behavior not exercised.

<!-- rule: verify-visibility = visible-only -->

**Hidden routes trap (Next 16).** Routes you navigated away from stay in the DOM inside hidden `<Activity>` wrappers. So `document.querySelector('h1')`, `[role=status]` or `nav a` can match a hidden page's copy and give false results or timings. When checking the current page's heading, skeleton or nav, by hand or in a timing script, select only visible elements (`el.checkVisibility()`, or Playwright's visible-only locators).
