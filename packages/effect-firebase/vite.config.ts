import { defineConfig } from "vite-plus";

export default defineConfig({
  pack: {
    entry: ["src/**/*.ts", "!src/**/internal/**"],
    unbundle: true,
    dts: {
      generator: "tsgo",
    },
    exports: { devExports: true },
  },
});
