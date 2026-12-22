import { it } from "@effect/vitest"
import { Effect, Schema } from "effect"
import * as V from "@effect-formver/effect-formver"
import { checkTypes } from "./check-types"

const Shape = Schema.Struct({
  recover: Schema.Boolean,
  tap: Schema.Boolean,
  repeatSave: Schema.Boolean,
  perAttempt: Schema.Boolean,
  retries: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 3 })),
})

const labels = ["charge", "save", "notify", "release"]

// Compute facts from actual executions, independently of the type-level model.
function assertions(traces: string[][], on: "success" | "failure" | "all") {
  const tests: string[] = []
  for (const name of labels) {
    const check = (holds: boolean, rule: string, value: string | number) => {
      if (!holds) tests.push("// @ts-expect-error observed a counterexample")
      tests.push(`workflow.pipe(V.verify({ ${name}: { ${rule}: ${JSON.stringify(value)}, on: "${on}" } }))`)
    }
    const counts = traces.map(path => path.filter(label => label === name).length)
    const min = Math.min(...counts)
    const max = Math.max(...counts)
    check(true, "atMost", max)
    if (max) check(false, "atMost", max - 1)
    check(true, "atLeast", min)
    check(false, "atLeast", min + 1)
    const facts = `V.Infer<typeof workflow, "${on}">["operations"]["${name}"]`
    tests.push(`expectTypeOf<${facts}["min"]>().toEqualTypeOf<${min}>()`)
    tests.push(`expectTypeOf<${facts}["max"]>().toEqualTypeOf<${max}>()`)
    for (const other of labels) {
      if (other === name) continue
      const bothPossible = max > 0 && traces.some(path => path.includes(other))
      const relations = {
        before: traces.every(path => !path.includes(other) ||
          (path.includes(name) && path.indexOf(name) < path.indexOf(other))),
        implies: traces.every(path => !path.includes(name) || path.includes(other)),
        exclusive: traces.every(path => !path.includes(name) || !path.includes(other)),
      }
      for (const [relation, holds] of Object.entries(relations)) {
        check(holds, relation, other)
        // Inference omits vacuous relations, even if an explicit check holds.
        tests.push(`expectTypeOf<"${other}" extends ${facts}["${relation}"] ? true : false>().toEqualTypeOf<${bothPossible && holds}>()`)
      }
    }
  }
  return tests.join("\n")
}

it.effect.prop("compiler rules agree with executions of generated workflows", { shape: Shape }, ({ shape }) =>
  Effect.gen(function* () {
    const { recover, tap, repeatSave, retries, perAttempt } = shape
    const traces: Record<"success" | "failure", string[][]> = { success: [], failure: [] }
    // Enumerate all tapes of up to three fallible calls per attempt. Cleanup
    // always succeeds, so it does not consume a bit of the tape.
    for (let tape = 0; tape < 2 ** (3 * (retries + 1)); tape++) {
      const calls: string[] = []
      let bit = 0
      const leaf = (name: string) => Effect.suspend(() => {
        calls.push(name)
        return tape & (1 << bit++) ? Effect.succeed(name) : Effect.fail(name)
      })
      const save = leaf("save").pipe(V.operation("save"))
      const notify = leaf("notify").pipe(V.operation("notify"))
      const release = Effect.sync(() => calls.push("release")).pipe(V.operation("release"))
      const start = leaf("charge").pipe(V.operation("charge"), V.matchEffect({
        onSuccess: () => save,
        onFailure: () => notify,
      }))
      const last = repeatSave ? save : notify
      const body = recover ? start.pipe(V.catch(() => last))
        : tap ? start.pipe(V.tap(() => last)) : start.pipe(V.flatMap(() => last))
      const run = perAttempt
        ? Effect.retry(body.pipe(V.ensuring(release)), { times: retries })
        : Effect.ensuring(Effect.retry(body, { times: retries }), release)
      const result = yield* Effect.match(run, {
        onSuccess: () => "success" as const,
        onFailure: () => "failure" as const,
      })
      traces[result].push(calls)
    }

    checkTypes(`
      import { Effect } from "effect"
      import { expectTypeOf } from "vitest"
      import * as V from "@effect-formver/effect-formver"
      declare const leaf: Effect.Effect<string, string>
      const save = leaf.pipe(V.operation("save"))
      const notify = leaf.pipe(V.operation("notify"))
      const release = Effect.succeed(1).pipe(V.operation("release"))
      const workflow = leaf.pipe(
        V.operation("charge"),
        V.matchEffect({ onSuccess: () => save, onFailure: () => notify }),
        V.${recover ? "catch" : tap ? "tap" : "flatMap"}(() => ${repeatSave ? "save" : "notify"}),
        ${perAttempt ? "V.ensuring(release)," : ""}
        V.retry({ times: ${retries} }),
        ${perAttempt ? "" : "V.ensuring(release),"}
      )
      ${assertions(traces.success, "success")}
      ${assertions(traces.failure, "failure")}
      ${assertions([...traces.success, ...traces.failure], "all")}
    `)
  }), { timeout: 30_000, arbitrary: { runs: 12 } })
