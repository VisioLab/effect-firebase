import { defineConfig } from "vite-plus";

export default defineConfig({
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
