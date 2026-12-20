import { spawnSync } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { basename, resolve } from "node:path"
import { expect } from "@effect/vitest"

// Literal counts have to reach TypeScript before erasure. Fixtures are
// typechecked in an isolated project under the package root and never executed.
export function checkTypes(source: string, options: { consumer?: string } = {}) {
  const root = resolve(import.meta.dirname, "..")
  const dir = mkdtempSync(resolve(root, ".formver-"))
  function compile(file: string, code: string, emit = false) {
    writeFileSync(`${dir}/tsconfig.json`, JSON.stringify({
      extends: "../tsconfig.json",
      compilerOptions: {
        skipLibCheck: true,
        ...(emit && {
          noEmit: false, declaration: true, emitDeclarationOnly: true, rootDir: "..", outDir: "out",
        }),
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
    compile("case.ts", source, options.consumer !== undefined)
    if (options.consumer !== undefined) {
      compile("consumer.ts", `import * as Lib from "./out/${basename(dir)}/case"\n${options.consumer}`)
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
