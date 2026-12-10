import { maintainers, recommended } from "@effect/tsgo/oxlint-presets";
import { defineConfig } from "vite-plus";

export default defineConfig({
  staged: {
    "*": "vp check --fix",
  },
  fmt: {},
  lint: {
    extends: [recommended, maintainers],
    jsPlugins: [
      { name: "vite-plus", specifier: "vite-plus/oxlint-plugin" },
      { name: "comments", specifier: "@visiolab/lint-plugin" },
    ],
    rules: {
      "vite-plus/prefer-vite-plus-imports": "error",
      "comments/no-comments": "error",
      "effecttsgo/unstable-api-usage": "off",
      "effecttsgo/prefer-effect-array": "error",
      "effecttsgo/prefer-effect-record": "error",
      "effecttsgo/prefer-effect-string": "error",
      "effecttsgo/prefer-barrel-import": "error",
      "typescript/no-non-null-assertion": "error",
      "typescript/no-unsafe-argument": "error",
      "typescript/no-unsafe-assignment": "error",
      "typescript/no-unsafe-call": "error",
      "typescript/no-unsafe-member-access": "error",
      "typescript/no-unsafe-return": "error",
      "typescript/no-unnecessary-type-assertion": "error",
      "typescript/no-unnecessary-condition": "error",
      "typescript/switch-exhaustiveness-check": "error",
      "typescript/only-throw-error": "error",
      "typescript/ban-ts-comment": "error",
      "typescript/strict-boolean-expressions": "error",
      "typescript/no-misused-promises": "error",
      "typescript/no-unsafe-function-type": "error",
    },
    options: { typeAware: true, typeCheck: true },
    overrides: [
      {
        files: [
          "packages/*/tests/**",
          "packages/*/typetest/**",
          "tools/firestore-conformance/**",
          "tools/functions-fixture/**",
        ],
        rules: { "effecttsgo/api-stability-leak": "off" },
      },
      {
        files: ["packages/*/typetest/**"],
        rules: {
          "effecttsgo/prefer-effect-array": "off",
          "effecttsgo/prefer-effect-record": "off",
          "effecttsgo/prefer-effect-string": "off",
        },
      },
      {
        files: ["apps/website/**"],
        rules: {
          "effecttsgo/prefer-effect-array": "off",
          "effecttsgo/prefer-effect-record": "off",
          "effecttsgo/prefer-effect-string": "off",
        },
      },
    ],
  },
  test: {
    projects: ["packages/*", "tools/firestore-conformance"],
  },
  run: {
    cache: true,
    tasks: {
      check: {
        command: ["vp -C apps/website exec astro check", "vp check"],
        cache: false,
      },
    },
  },
});
