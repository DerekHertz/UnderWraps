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
  ],
});

tester.run("no-banner-comments", comments.rules["no-banner-comments"], {
  valid: [
    "// Auth.js tables -- see the adapter.\nconst a = 1;",
    "// a --> b\nconst a = 1;",
    "/**\n * A doc comment.\n */\nconst a = 1;",
    "// eslint-disable-next-line no-console -- once\nconsole.log(1);",
  ],
  invalid: [
    { code: "// ----------\nconst a = 1;", errors: [{ messageId: "banner" }] },
    { code: "// ---------- JSON-LD ----------\nconst a = 1;", errors: [{ messageId: "banner" }] },
    { code: "// ===== Domain =====\nconst a = 1;", errors: [{ messageId: "banner" }] },
    { code: "/* ***** */\nconst a = 1;", errors: [{ messageId: "banner" }] },
    { code: "//////////\nconst a = 1;", errors: [{ messageId: "banner" }] },
    { code: "/*\n * ------\n * Section\n */\nconst a = 1;", errors: [{ messageId: "banner" }] },
  ],
});
