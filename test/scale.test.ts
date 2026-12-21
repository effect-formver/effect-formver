import { it } from "@effect/vitest"
import { checkTypes } from "./check-types"

it("many correlated branches keep their counts and order without enumerating all label sequences", () => {
  checkTypes(`
    import { Effect } from "effect"
    import * as V from "@effect-formver/effect-formver"
    declare const leaf: Effect.Effect<number, "error">
    const left = leaf.pipe(V.operation("left"))
    const right = leaf.pipe(V.operation("right"))
    const step = V.branch({ onTrue: () => left, onFalse: () => right.pipe(V.andThen(right)) })
    const decision = leaf.pipe(V.operation("begin"), V.decide(n => n > 0))
    const job = decision${".pipe(step)".repeat(40)}.pipe(V.endDecision)
    job.pipe(V.verify({
      begin: { before: "right" },
      left: { atMost: 40, exclusive: "right" },
      right: { atMost: 80 },
    }))
    // @ts-expect-error The right branch can use every call.
    job.pipe(V.assertAtMost("right", 79))
  `)
})

it("52 nested binary retries fit but the 53rd would exceed safe integer precision", () => {
  checkTypes(`
    import { Effect } from "effect"
    import * as V from "@effect-formver/effect-formver"
    declare const leaf: Effect.Effect<number, "error">
    const read = leaf.pipe(V.operation("read"))
    const retry = V.retry({ times: 1 })
    const job = read${".pipe(retry)".repeat(52)}
    job.pipe(V.assertExactly("read", ${2 ** 52}, { on: "failure" }))
    job.pipe(V.assertBetween("read", 1, ${2 ** 52}, { on: "success" }))
    // @ts-expect-error The first attempt can succeed.
    job.pipe(V.assertAtLeast("read", 2))
    // @ts-expect-error One further retry would require an unsafe count.
    job.pipe(retry)
  `)
})

it("a wide parallel group preserves counts and happens before its continuation", () => {
  const size = 129
  checkTypes(`
    import { Effect } from "effect"
    import * as V from "@effect-formver/effect-formver"
    declare const leaf: Effect.Effect<number, "error">
    const read = leaf.pipe(V.operation("read"))
    const save = leaf.pipe(V.operation("save"))
    const job = V.parallel([${Array(size).fill("read").join(", ")}]).pipe(V.andThen(save))
    job.pipe(V.verify({ read: { exactly: ${size}, before: "save" } }))
    // @ts-expect-error Even when some reads fail, every sibling runs.
    job.pipe(V.assertAtMost("read", ${size - 1}, { on: "failure" }))
  `)
})
