import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import prettier from "eslint-config-prettier/flat";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  prettier,
  {
    // Claims are hidden from the list owner (#9). Outside the db and claims
    // modules, read them only through claimsVisibleTo(db, viewer, owner).
    files: ["**/*.{ts,tsx,mts}"],
    ignores: ["src/db/**", "src/claims/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@/db/schema", "**/db/schema"],
              importNames: ["claims"],
              message:
                "Read claims via claimsVisibleTo (src/db/claims.ts) so the list owner never sees them.",
            },
          ],
        },
      ],
    },
  },
  globalIgnores([
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    "playwright-report/**",
    "test-results/**",
  ]),
]);

export default eslintConfig;
