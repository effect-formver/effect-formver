import { spawnSync } from "node:child_process"
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"
import { expect } from "@effect/vitest"

// Literal counts must reach TypeScript before erasure. Fixtures are typechecked
// in an isolated project under the package root and never executed.
export function checkTypes(source: string, options: { consumer?: string } = {}) {
  const root = resolve(import.meta.dirname, "..")
  const dir = mkdtempSync(resolve(root, ".formver-"))
  const external = options.consumer !== undefined
  function compile(file: string, code: string, emit = false) {
    writeFileSync(`${dir}/tsconfig.json`, JSON.stringify({
      extends: "../tsconfig.json",
      compilerOptions: {
        skipLibCheck: !external,
        ...(external && { module: "NodeNext", moduleResolution: "NodeNext" }),
        ...(emit && { noEmit: false, declaration: true, emitDeclarationOnly: true, rootDir: ".", outDir: "out" }),
      },
      include: [file],
    }))
    writeFileSync(`${dir}/${file}`, code)
    const result = spawnSync(process.execPath, [
      "node_modules/typescript/bin/tsc", "--project", dir, "--pretty", "false",
    ], { cwd: root, encoding: "utf8" })
    if (result.error) throw result.error
    expect(result.status, result.stdout + result.stderr).toBe(0)
  }
  try {
    if (external) {
      // A self-reference can hide accidental dependencies on private source
      // files in emitted declarations. Import a copy as an installed package.
      writeFileSync(`${dir}/package.json`, JSON.stringify({ type: "module" }))
      const lib = `${dir}/node_modules/effect-formver`
      cpSync(`${root}/src`, `${lib}/src`, { recursive: true })
      cpSync(`${root}/package.json`, `${lib}/package.json`)
    }
    compile("case.ts", source, external)
    if (options.consumer !== undefined) {
      compile("consumer.ts", `import * as Lib from "./out/case.js"\n${options.consumer}`)
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
