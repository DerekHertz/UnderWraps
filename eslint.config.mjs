import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import prettier from "eslint-config-prettier/flat";
import comments from "./scripts/eslint-comments.mjs";

const CODE = ["**/*.{js,jsx,mjs,cjs,ts,tsx,mts,cts}"];

// Any specifier that resolves to src/db/schema.ts: "@/db/schema", relative "../db/schema", with or
// without an extension (".js").
const SCHEMA = String.raw`(^|/)db/schema(\.[cm]?[jt]sx?)?$`;

const CLAIMS = ["claims", "claimContributors"];
const CLAIMS_MESSAGE =
  "Read claims via claimsVisibleTo (src/db/claims.ts) so the list owner never sees them.";
const OFF_LIST = ["offListGifts"];
const OFF_LIST_MESSAGE =
  "Read off-list gifts via offListGiftsVisibleTo (src/db/off-list-gifts.ts) so the recipient never sees them.";

const ban = (importNames, message) => ({
  "no-restricted-imports": ["error", { patterns: [{ regex: SCHEMA, importNames, message }] }],
});

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  prettier,
  {
    files: CODE,
    ignores: ["src/db/**", "src/claims/**", "src/off-list/**"],
    // One pattern, so a namespace import of the schema is one error, not one per table.
    rules: ban([...CLAIMS, ...OFF_LIST], `${CLAIMS_MESSAGE} ${OFF_LIST_MESSAGE}`),
  },
  // Each module that owns one of the hidden tables may import that table, and only that one.
  {
    files: ["src/claims/**/*.{js,jsx,mjs,cjs,ts,tsx,mts,cts}"],
    rules: ban(OFF_LIST, OFF_LIST_MESSAGE),
  },
  {
    files: ["src/off-list/**/*.{js,jsx,mjs,cjs,ts,tsx,mts,cts}"],
    rules: ban(CLAIMS, CLAIMS_MESSAGE),
  },
  {
    files: ["**/*.{js,jsx,mjs,cjs,ts,tsx,mts,cts}"],
    ignores: ["mockups/**"],
    plugins: { comments },
    rules: {
      "comments/no-commented-out-code": "error",
      "comments/no-banner-comments": "error",
    },
  },
  {
    files: ["**/*.{ts,tsx}"],
    ignores: ["src/db/client-of.ts"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector:
            "MemberExpression[object.type='TSAsExpression']:matches([property.name='$client'], [property.value='$client'])",
          message:
            "Use clientOf() from src/db/client-of.ts to reach the database client, not a cast.",
        },
        {
          selector:
            "AssignmentExpression[left.type='MemberExpression'][left.property.name='query'][left.object.type='TSAsExpression']",
          message:
            "Use clientOf() from src/db/client-of.ts to replace the database client's query, not a cast.",
        },
        {
          selector:
            "TSAsExpression[expression.type='TSAsExpression'][expression.typeAnnotation.type='TSUnknownKeyword']:has(TSPropertySignature[key.name='rows'])",
          message: "Use rowsOf() from src/db/client-of.ts to read query rows, not `as unknown as`.",
        },
        {
          selector:
            "TSAsExpression[expression.type='TSAsExpression'][expression.typeAnnotation.type='TSUnknownKeyword']:has(TSPropertySignature[key.name='$client'])",
          message:
            "Use clientOf() from src/db/client-of.ts to reach the database client, not `as unknown as`.",
        },
        {
          selector:
            "TSAsExpression[expression.type='TSAsExpression'][expression.typeAnnotation.type='TSUnknownKeyword']:has(TSPropertySignature[key.name='query'])",
          message:
            "Use clientOf() from src/db/client-of.ts to replace the database client's query, not `as unknown as`.",
        },
      ],
    },
  },
  globalIgnores([
    ".agents/**",
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    "playwright-report/**",
    "test-results/**",
  ]),
]);

export default eslintConfig;
