import { defineConfig } from "vite-plus";

export default defineConfig({
  staged: {
    "*": "vp check --fix",
  },
  pack: {
    minify: true,
    dts: {
      tsgo: true,
    },
    exports: true,
    outExtensions: () => ({
      js: ".js",
      dts: ".d.ts",
    }),
    format: ["esm", "umd"],
    outputOptions: {
      name: "cssSanitizer",
    },
  },
  lint: {
    options: {
      typeAware: true,
      typeCheck: true,
    },
  },
  fmt: {},
});
