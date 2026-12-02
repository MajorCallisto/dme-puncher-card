import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { FlatCompat } from "@eslint/eslintrc";

const compat = new FlatCompat({ baseDirectory: dirname(fileURLToPath(import.meta.url)) });

const eslintConfig = [
  // reference/ is the local design export (read-only); the rest is build output
  { ignores: ["reference/**", ".next/**", "node_modules/**", "next-env.d.ts"] },
  ...compat.extends("next/core-web-vitals", "next/typescript"),
  {
    rules: {
      // house style: arrow functions rather than function declarations
      "func-style": ["error", "expression"],
      "prefer-arrow-callback": "error",
    },
  },
];

export default eslintConfig;
