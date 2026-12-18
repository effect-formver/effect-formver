import { it } from "@effect/vitest"
import { Effect, Schema } from "effect"
import * as V from "effect-formver"
import { checkTypes } from "./check-types"

const Shape = Schema.Struct({
  recover: Schema.Boolean,
  repeatSave: Schema.Boolean,
  retry: Schema.Boolean,
  success: Schema.Boolean,
})

it.effect.prop("compiler rules agree with executions of generated workflows", { shape: Shape }, ({ shape }) =>
  Effect.gen(function* () {
    const { recover, repeatSave, retry, success } = shape
    const on = success ? "success" : "failure"
    const traces: string[][] = []
    // At most three invocations per attempt. Enumerate every possible tape
    // of typed leaf outcomes, including a different branch on the second try.
    for (let tape = 0; tape < 2 ** (retry ? 6 : 3); tape++) {
      const calls: string[] = []
      const leaf = (name: string) => Effect.suspend(() => {
        calls.push(name)
        return tape & (1 << (calls.length - 1)) ? Effect.succeed(name) : Effect.fail(name)
      })
      const save = leaf("save").pipe(V.operation("save"))
      const notify = leaf("notify").pipe(V.operation("notify"))
      const start = leaf("charge").pipe(V.operation("charge"), V.matchEffect({
        onSuccess: () => save,
        onFailure: () => notify,
      }))
      const last = repeatSave ? save : notify
      const body = recover ? start.pipe(V.catch(() => last)) : start.pipe(V.flatMap(() => last))
      const result = yield* Effect.match(retry ? body.pipe(V.retry({ times: 1 })) : body, {
        onSuccess: () => "success",
        onFailure: () => "failure",
      })
      if (result === on) traces.push(calls)
    }

    // Specialize the same shape to literals for TypeScript. The oracle reads
    // observed invocations only, without consulting the verifier's metadata.
    const check = (holds: boolean, rule: string, ...args: (string | number)[]) =>
      (holds ? "" : "// @ts-expect-error observed a counterexample\n") +
      `workflow.pipe(V.${rule}(${args.map(arg => JSON.stringify(arg)).join(", ")}, { on: "${on}" }))`
    const saves = traces.map(path => path.filter(name => name === "save").length)
    const max = Math.max(...saves)
    const ordered = traces.every(path => !path.includes("notify") ||
      (path.includes("save") && path.indexOf("save") < path.indexOf("notify")))
    const implies = traces.every(path => !path.includes("save") || path.includes("notify"))
    const exclusive = traces.every(path => !path.includes("save") || !path.includes("notify"))
    checkTypes(`
      import { Effect } from "effect"
      import { expectTypeOf } from "vitest"
      import * as V from "effect-formver"
      declare const leaf: Effect.Effect<string, string>
      const save = leaf.pipe(V.operation("save"))
      const notify = leaf.pipe(V.operation("notify"))
      const workflow = leaf.pipe(
        V.operation("charge"),
        V.matchEffect({ onSuccess: () => save, onFailure: () => notify }),
        V.${recover ? "catch" : "flatMap"}(() => ${repeatSave ? "save" : "notify"}),
        V.retry({ times: ${retry ? 1 : 0} }),
      )
      type Save = V.Infer<typeof workflow, "${on}">["operations"]["save"]
      expectTypeOf<Save["min"]>().toEqualTypeOf<${Math.min(...saves)}>()
      expectTypeOf<Save["max"]>().toEqualTypeOf<${max}>()
      expectTypeOf<"notify" extends Save["before"] ? true : false>().toEqualTypeOf<${ordered}>()
      expectTypeOf<"notify" extends Save["implies"] ? true : false>().toEqualTypeOf<${implies}>()
      expectTypeOf<"notify" extends Save["exclusive"] ? true : false>().toEqualTypeOf<${exclusive}>()
      ${check(true, "assertAtMost", "save", max)}
      ${max ? check(false, "assertAtMost", "save", max - 1) : ""}
      ${check(ordered, "assertBefore", "save", "notify")}
      ${check(implies, "assertImplies", "save", "notify")}
      ${check(exclusive, "assertExclusive", "save", "notify")}
    `)
  }), { timeout: 30_000, arbitrary: { runs: 12 } })
