import { spawnSync } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"
import { expect } from "@effect/vitest"

// Literal counts have to reach TypeScript before erasure. This fixture is
// typechecked in an isolated project under the package root and never executed.
export function checkTypes(source: string) {
  const root = resolve(import.meta.dirname, "..")
  const dir = mkdtempSync(resolve(root, ".formver-"))
  try {
    writeFileSync(`${dir}/tsconfig.json`, JSON.stringify({
      extends: "../tsconfig.json",
      // The regular project check validates dependency declarations once.
      compilerOptions: { skipLibCheck: true },
      include: ["case.ts"],
    }))
    writeFileSync(`${dir}/case.ts`, source)
    const result = spawnSync(process.execPath, [
      "node_modules/typescript/bin/tsc", "--project", dir, "--pretty", "false",
    ], { cwd: root, encoding: "utf8" })
    if (result.error) throw result.error
    expect(result.status, result.stdout + result.stderr).toBe(0)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
