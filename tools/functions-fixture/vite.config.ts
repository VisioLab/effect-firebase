import { defineConfig } from "vite-plus";

export default defineConfig({
  pack: {
    entry: ["src/index.ts"],
    format: "esm",
    outDir: "dist",
    dts: false,
    platform: "node",
    deps: {
      neverBundle: [
        "firebase-functions",
        /^firebase-functions\//,
        "firebase-admin",
        /^firebase-admin\//,
      ],
    },
  },
});
