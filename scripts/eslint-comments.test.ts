import { RuleTester } from "eslint";
import { describe, it } from "vitest";
import comments from "./eslint-comments.mjs";

RuleTester.describe = describe;
RuleTester.it = it;
RuleTester.itOnly = it.only;

const tester = new RuleTester({ languageOptions: { ecmaVersion: "latest", sourceType: "module" } });

tester.run("no-commented-out-code", comments.rules["no-commented-out-code"], {
  valid: [
    "// Let it finish sliding in.\nconst a = 1;",
    "// return early\nconst a = 1;",
    "// router.prefetch(...) on a link\nconst a = 1;",
    "// See https://example.com/x (#59).\nconst a = 1;",
    "// eslint-disable-next-line no-console\nconsole.log(1);",
    "// prettier-ignore\nconst a = [1,2];",
    "// @ts-expect-error a ListId is not a MemberId\nconst a = 1;",
    "/** @example\n * const x = f();\n */\nconst a = 1;",
    "// One line of prose;\n// then another (with a parenthesis).\nconst a = 1;",
    "// TODO\nconst a = 1;",
    "// { a: 1 }\nconst a = 1;",
    "// TODO(owner)\nconst a = 1;",
    "// FIXME(ann) once the editor ships (#7)\nconst a = 1;",
    "// NOTE(x)\nconst a = 1;",
    "// Example usage:\n// new URL(path, origin)\nconst a = 1;",
    "// e.g.\n// foo(bar);\nconst a = 1;",
    "// Usage:\n// await run();\n// done(1);\nconst a = 1;",
    "/**\n * Builds a link.\n * @example\n * new URL(path, origin);\n */\nconst a = 1;",
    "// TODO (owner)\nconst a = 1;",
    "// Note (owner)\nconst a = 1;",
    "// todo(ann)\nconst a = 1;",
    "// Hack (x)\nconst a = 1;",
    "// e.g.:\n// foo(bar);\nconst a = 1;",
    "// Examples:\n// foo(1);\n// foo(2);\nconst a = 1;",
    "// For instance:\n// if (ready) {\n//   start();\n// }\nconst a = 1;",
  ],
  invalid: [
    { code: "// const x = 1;\nconst a = 1;", errors: [{ messageId: "code" }] },
    { code: "// await db.delete(items);\nconst a = 1;", errors: [{ messageId: "code" }] },
    { code: "// foo(bar);\nconst a = 1;", errors: [{ messageId: "code" }] },
    { code: "// import { x } from './x';\nconst a = 1;", errors: [{ messageId: "code" }] },
    { code: "// a.b = c;\nconst a = 1;", errors: [{ messageId: "code" }] },
    {
      code: "// if (ready) {\n//   start();\n// }\nconst a = 1;",
      errors: [{ messageId: "code", line: 1 }],
    },
    {
      code: "// Old path, kept for now:\n// return render(list);\nconst a = 1;",
      errors: [{ messageId: "code", line: 2 }],
    },
    { code: "/* const y = f(); */\nconst a = 1;", errors: [{ messageId: "code" }] },
    {
      code: "// Examples are covered in integration tests.\n// const oldMode = getMode();\nconst a = 1;",
      errors: [{ messageId: "code", line: 2 }],
    },
    {
      code: "// i.e. this runs before startup.\n// const oldMode = getMode();\nconst a = 1;",
      errors: [{ messageId: "code", line: 2 }],
    },
    {
      code: "// For example, the old path:\n// const oldMode = getMode();\nconst a = 1;",
      errors: [{ messageId: "code", line: 2 }],
    },
    {
      code: "// Usage:\n// await run();\n// Then it stops.\n// const oldMode = getMode();\nconst a = 1;",
      errors: [{ messageId: "code", line: 4 }],
    },
    {
      code: "// e.g. the old path\n// const oldMode = getMode();\nconst a = 1;",
      errors: [{ messageId: "code", line: 2 }],
    },
    {
      code: "// Usage:\n// await run();\n// TODO (ann)\n// const oldMode = getMode();\nconst a = 1;",
      errors: [{ messageId: "code", line: 4 }],
    },
    {
      code: "// Use this helper as follows:\n// const oldMode = getMode();\nconst a = 1;",
      errors: [{ messageId: "code", line: 2 }],
    },
  ],
});

tester.run("no-banner-comments", comments.rules["no-banner-comments"], {
  valid: [
    "// Auth.js tables -- see the adapter.\nconst a = 1;",
    "// a --> b\nconst a = 1;",
    "/**\n * A doc comment.\n */\nconst a = 1;",
    "// eslint-disable-next-line no-console -- once\nconsole.log(1);",
    "/**\n * Sets up.\n * @example\n * ### Local setup\n * pnpm dev\n */\nconst a = 1;",
    "/**\n * Prints a rule.\n * @example\n * ----------\n * @returns nothing\n */\nconst a = 1;",
    "// Generated IDs look like gift_###\nconst a = 1;",
    "// ### is the placeholder\nconst a = 1;",
    "// ==========\n// SPDX-License-Identifier: MIT\n// ==========\nconst a = 1;",
    "/* ==========\n * Copyright 2026 Example Co.\n * ========== */\nconst a = 1;",
    "// ==== Copyright (c) 2026 Example Co. ====\nconst a = 1;",
    "// ==========\n// Copyright © 2026 Example Co.\n// All rights reserved.\n// ==========\nconst a = 1;",
    "/**\n * Prints a rule.\n *   @example\n * ==========\n */\nconst a = 1;",
  ],
  invalid: [
    { code: "// ----------\nconst a = 1;", errors: [{ messageId: "banner" }] },
    { code: "// ---------- JSON-LD ----------\nconst a = 1;", errors: [{ messageId: "banner" }] },
    { code: "// ===== Domain =====\nconst a = 1;", errors: [{ messageId: "banner" }] },
    { code: "/* ***** */\nconst a = 1;", errors: [{ messageId: "banner" }] },
    { code: "//////////\nconst a = 1;", errors: [{ messageId: "banner" }] },
    { code: "/*\n * ------\n * Section\n */\nconst a = 1;", errors: [{ messageId: "banner" }] },
    { code: "/* ==== x ==== */\nconst a = 1;", errors: [{ messageId: "banner" }] },
    { code: "// ---- Title ----\nconst a = 1;", errors: [{ messageId: "banner" }] },
    {
      code: "// ==========\n// Section\n// ==========\nconst a = 1;",
      errors: [{ messageId: "banner" }, { messageId: "banner" }],
    },
    {
      code: "// Copyright is displayed in the footer.\n// ---- Startup ----\nconst a = 1;",
      errors: [{ messageId: "banner", line: 2 }],
    },
    {
      code: "// ==========\n// SPDX-License-Identifier: MIT\n// ==========\n// ---- Startup ----\nconst a = 1;",
      errors: [{ messageId: "banner", line: 4 }],
    },
    {
      code: "// SPDX-License-Identifier: MIT\n\n// ---- Startup ----\nconst a = 1;",
      errors: [{ messageId: "banner", line: 3 }],
    },
    {
      code: "/*\n * SPDX-License-Identifier: MIT\n *\n * ==========\n */\nconst a = 1;",
      errors: [{ messageId: "banner", line: 1 }],
    },
    {
      code: "/**\n * Mentions the @example tag in prose.\n * ==========\n */\nconst a = 1;",
      errors: [{ messageId: "banner", line: 1 }],
    },
    {
      code: "/**\n * @example\n * run();\n * @returns nothing\n * ==========\n */\nconst a = 1;",
      errors: [{ messageId: "banner", line: 1 }],
    },
  ],
});
