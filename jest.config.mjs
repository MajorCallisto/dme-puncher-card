import nextJest from "next/jest.js";

// next/jest compiles TypeScript and JSX with Next's own SWC transform and stubs CSS imports.
const createJestConfig = nextJest({ dir: "./" });

/** @type {import("jest").Config} */
const config = {
  // lib and API tests run in Node; a test that needs a DOM asks for it with a `@jest-environment jsdom` docblock
  testEnvironment: "node",
  setupFilesAfterEnv: ["<rootDir>/jest.setup.ts"],
  testMatch: ["<rootDir>/src/**/*.test.{ts,tsx}"],
  testPathIgnorePatterns: ["<rootDir>/node_modules/", "<rootDir>/.next/", "<rootDir>/reference/"],
  modulePathIgnorePatterns: ["<rootDir>/.next/", "<rootDir>/reference/"],
  // the same aliases as tsconfig.json
  moduleNameMapper: {
    "^@/(.*)$": "<rootDir>/src/$1",
    "^@sanity-root/(.*)$": "<rootDir>/sanity/$1",
  },
  clearMocks: true,
  collectCoverageFrom: [
    "src/lib/**/*.ts",
    "src/app/api/**/route.ts",
    "src/app/patterns/*/page.tsx",
    "src/editor/**/*.ts",
    "!src/**/*.test.{ts,tsx}",
  ],
  coverageDirectory: "coverage",
  coverageReporters: ["text", "text-summary"],
};

export default createJestConfig(config);
