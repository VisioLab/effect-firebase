import { maintainers, recommended } from "@effect/tsgo/oxlint-presets";
import { defineConfig } from "vite-plus";

export default defineConfig({
  staged: {
    "*": "vp check --fix",
  },
  fmt: {},
  lint: {
    extends: [recommended, maintainers],
    jsPlugins: [{ name: "vite-plus", specifier: "vite-plus/oxlint-plugin" }],
    rules: {
      "vite-plus/prefer-vite-plus-imports": "error",
      "effecttsgo/unstable-api-usage": "off",
      // Effect's `Array`, `Record` and `String` over the native methods, so
      // non-empty arrays, typed keys and `Option` survive each step.
      "effecttsgo/prefer-effect-array": "error",
      "effecttsgo/prefer-effect-record": "error",
      "effecttsgo/prefer-effect-string": "error",
      "effecttsgo/prefer-barrel-import": "error",
      "typescript/no-non-null-assertion": "error",
      // `any` stays where it is written, and a check or cast the types make
      // redundant is removed rather than kept as noise.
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
        // Test helpers are exported between test files, not published, so
        // they have no stability of their own to guard.
        // The conformance suite and the Functions fixture are test helpers of
        // the same kind.
        files: [
          "packages/*/tests/**",
          "packages/*/typetest/**",
          "tools/firestore-conformance/**",
          "tools/functions-fixture/**",
        ],
        rules: { "effecttsgo/api-stability-leak": "off" },
      },
      {
        // Type tests pin how the packages read in their users' code, such as
        // `snapshot.docs.filter(Posts.contains)` narrowing, which this repo's
        // preference for Effect's modules does not bind.
        files: ["packages/*/typetest/**"],
        rules: {
          "effecttsgo/prefer-effect-array": "off",
          "effecttsgo/prefer-effect-record": "off",
          "effecttsgo/prefer-effect-string": "off",
        },
      },
      {
        // The website is an Astro app without Effect, so it has no `Array`,
        // `Record` or `String` modules to prefer.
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
    // Run each package under its own config, so a root `vp test` picks up each
    // package's `test` settings, such as the emulator `env` and `globalSetup`.
    // The conformance suite is listed by name rather than as `tools/*`, which
    // would also pick up any stray folder there.
    projects: ["packages/*", "tools/firestore-conformance"],
  },
  run: {
    cache: true,
    tasks: {
      // `vp check`, after `astro check` has type-checked the website's `.astro`
      // files, which `vp check` does not read. `astro check` first generates
      // the website's `astro:content` types into `apps/website/.astro`, which
      // a fresh checkout lacks and `vp check` needs.
      check: {
        command: ["vp -C apps/website exec astro check", "vp check"],
        // `astro check` runs the content loaders, which read the packages.
        cache: false,
      },
    },
  },
});
