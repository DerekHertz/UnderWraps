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
