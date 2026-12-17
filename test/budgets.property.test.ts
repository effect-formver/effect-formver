import { spawnSync } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"
import { expect, it } from "@effect/vitest"
import { Schema } from "effect"

// Literal counts have to reach TypeScript before erasure. This fixture is
// typechecked in an isolated project under the package root and never executed.
function checkTypes(source: string) {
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

function checkBudget(inner: number, outer: number) {
  const maximum = (inner + 1) * (outer + 1)
  checkTypes(`
    import { Effect } from "effect"
    import * as V from "effect-formver"

    declare const request: Effect.Effect<string, "timeout">
    const workflow = request.pipe(
      V.operation("request"),
      V.retry({ times: ${inner} }),
      V.retry({ times: ${outer} }),
    )
    workflow.pipe(V.assertAtMost("request", ${maximum}))
    workflow.pipe(V.assertExactly("request", ${maximum}, { on: "failure" }))
    // @ts-expect-error All attempts may fail, so one fewer is insufficient.
    workflow.pipe(V.assertAtMost("request", ${maximum - 1}))
  `)
}

// A single fallible leaf nested under two retry policies fits in 8 x 8 calls.
const Retries = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 7 }))

it.prop(
  "nested retry exhaustion reaches exactly the product of the attempt counts",
  { inner: Retries, outer: Retries },
  ({ inner, outer }) => checkBudget(inner, outer),
  { timeout: 30_000, arbitrary: { runs: 12 } },
)

it("zero retries allow exactly one attempt", () => checkBudget(0, 0))
it("nested retries can reach the 64-call limit", () => checkBudget(7, 7))
