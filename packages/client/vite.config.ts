import { defineConfig } from "vite-plus";

export default defineConfig({
  test: {
    env: {
      FIRESTORE_EMULATOR_HOST: process.env["FIRESTORE_EMULATOR_HOST"] ?? "127.0.0.1:8080",
    },
    globalSetup: ["./tests/emulator.ts"],
  },
  pack: {
    entry: ["src/**/*.ts", "!src/**/internal/**"],
    unbundle: true,
    sourcemap: true,
    dts: {
      generator: "tsgo",
      sourcemap: true,
    },
    exports: { devExports: true },
    outputOptions: { sourcemapExcludeSources: true },
  },
});
