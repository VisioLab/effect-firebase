import { defineConfig } from "vite-plus";

export default defineConfig({
  test: {
    env: {
      FUNCTIONS_EMULATOR_HOST: process.env["FUNCTIONS_EMULATOR_HOST"] ?? "127.0.0.1:5001",
      FIRESTORE_EMULATOR_HOST: process.env["FIRESTORE_EMULATOR_HOST"] ?? "127.0.0.1:8080",
      GCLOUD_PROJECT: "demo-effect-firebase",
    },
    globalSetup: ["./tests/emulator.ts"],
  },
  pack: {
    entry: ["src/**/*.ts", "!src/**/internal/**"],
    unbundle: true,
    root: "src",
    sourcemap: true,
    dts: {
      generator: "tsgo",
      sourcemap: true,
    },
    exports: { devExports: true },
    outputOptions: { sourcemapExcludeSources: true },
  },
});
