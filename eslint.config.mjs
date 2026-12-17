import nextVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";
import prettier from "eslint-config-prettier/flat";

const restrict = (patterns, message) => [
  "error",
  {
    patterns: [{ group: patterns, message }],
  },
];

const eslintConfig = [
  { ignores: ["coverage/**"] },
  ...nextVitals,
  ...nextTypescript,
  {
    files: ["src/app/api/**/*.ts"],
    ignores: ["src/app/api/chat/**/*.ts", "src/app/api/voice/**/*.ts"],
    rules: {
      "no-restricted-imports": restrict(
        ["@/repositories/*", "@/db/*", "@/agent/*", "../**/repositories/*", "../**/db/*", "../**/agent/*"],
        "API routes may only import from services, validation, and lib (agent is allowed only in /api/chat and /api/voice).",
      ),
    },
  },
  {
    files: ["src/app/api/chat/**/*.ts", "src/app/api/voice/**/*.ts"],
    rules: {
      "no-restricted-imports": restrict(
        ["@/repositories/*", "@/db/*", "../**/repositories/*", "../**/db/*"],
        "/api/chat and /api/voice may not import repositories or db directly.",
      ),
    },
  },
  {
    files: ["src/components/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": restrict(
        [
          "@/services/*",
          "@/repositories/*",
          "@/db/*",
          "@/agent/*",
          "../**/services/*",
          "../**/repositories/*",
          "../**/db/*",
          "../**/agent/*",
        ],
        "Components may not import services, repositories, db, or agent.",
      ),
    },
  },
  {
    files: ["src/agent/**/*.ts"],
    rules: {
      "no-restricted-imports": restrict(
        [
          "@/repositories/*",
          "@/db/*",
          "@/app/*",
          "@/components/*",
          "../**/repositories/*",
          "../**/db/*",
          "../**/app/*",
          "../**/components/*",
        ],
        "Agent code may only import services, validation, and lib.",
      ),
    },
  },
  {
    files: ["src/services/**/*.ts"],
    rules: {
      "no-restricted-imports": restrict(
        [
          "@/agent/*",
          "@/app/*",
          "@/components/*",
          "../**/agent/*",
          "../**/app/*",
          "../**/components/*",
        ],
        "Services may not import agent, app, or components.",
      ),
    },
  },
  {
    files: ["src/repositories/**/*.ts"],
    rules: {
      "no-restricted-imports": restrict(
        [
          "@/services/*",
          "@/agent/*",
          "@/app/*",
          "@/components/*",
          "../**/services/*",
          "../**/agent/*",
          "../**/app/*",
          "../**/components/*",
        ],
        "Repositories may only import db and lib.",
      ),
    },
  },
  {
    files: ["src/db/**/*.ts"],
    rules: {
      "no-restricted-imports": restrict(
        [
          "@/services/*",
          "@/repositories/*",
          "@/agent/*",
          "@/app/*",
          "@/components/*",
          "@/validation/*",
          "../**/services/*",
          "../**/repositories/*",
          "../**/agent/*",
          "../**/app/*",
          "../**/components/*",
          "../**/validation/*",
        ],
        "db layer may only import lib.",
      ),
    },
  },
  prettier,
];

export default eslintConfig;
