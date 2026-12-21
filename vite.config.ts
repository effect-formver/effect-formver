/// <reference types="bun" />

import { defineConfig, normalizePath } from "vite"
import pkg from "./package.json" with { type: "json" }

const manifest = {
  name: pkg.name,
  version: pkg.version,
  description: pkg.description,
  license: pkg.license,
  type: pkg.type,
  repository: pkg.repository,
  homepage: pkg.homepage,
  bugs: pkg.bugs,
  publishConfig: pkg.publishConfig,
  exports: { types: "./types/index.d.ts", default: "./index.js" },
  // Vite resolves internal imports in JS. The emitted declarations keep them.
  imports: { "#formver/*": { types: "./types/*.d.ts" } },
  files: [...pkg.files, "index.js", "types", "AGENTS.md", "LICENSE"],
  dependencies: pkg.dependencies,
}

export default defineConfig({
  publicDir: false,
  build: {
    minify: false,
    lib: { entry: "src/index.ts", formats: ["es"], fileName: "index" },
    rolldownOptions: { external: [/^effect(?:\/|$)/] },
  },
  plugins: [{
    name: "effect-formver-package",
    apply: "build",
    async generateBundle() {
      const emit = (fileName: string, source: string | Uint8Array) =>
        this.emitFile({ type: "asset", fileName, source })

      emit("package.json", JSON.stringify(manifest, null, 2) + "\n")
      emit("AGENTS.md", await Bun.file("package/consumer-guide.md").bytes())
      emit("README.md", await Bun.file("README.md").bytes())
      emit("LICENSE", await Bun.file("LICENSE").bytes())
      for (const dir of pkg.files) {
        const sources = new Bun.Glob(`${dir}/**/*.ts`)
        for await (const file of sources.scan(".")) {
          emit(normalizePath(file), await Bun.file(file).bytes())
        }
      }
    },
  }],
})
