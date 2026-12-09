import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import prettier from "eslint-config-prettier/flat";
import comments from "./scripts/eslint-comments.mjs";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  prettier,
  {
    files: ["**/*.{js,jsx,mjs,cjs,ts,tsx,mts,cts}"],
    ignores: ["src/db/**", "src/claims/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              // Any specifier that resolves to src/db/schema.ts: "@/db/schema",
              // relative "../db/schema", with or without an extension (".js").
              regex: String.raw`(^|/)db/schema(\.[cm]?[jt]sx?)?$`,
              importNames: ["claims", "claimContributors"],
              message:
                "Read claims via claimsVisibleTo (src/db/claims.ts) so the list owner never sees them.",
            },
          ],
        },
      ],
    },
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
          selector: "MemberExpression[property.name='$client'] > TSAsExpression",
          message:
            "Use clientOf() from src/db/client-of.ts to reach the database client, not a cast.",
        },
        {
          selector:
            "AssignmentExpression > MemberExpression[property.name='query'] > TSAsExpression",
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
