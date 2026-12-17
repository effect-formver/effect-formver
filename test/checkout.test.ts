import { expect, it } from "@effect/vitest"
import { Effect } from "effect"
import * as V from "effect-formver"

it.effect("retries only the save and returns its result after a typed failure", () =>
  Effect.gen(function* () {
    const calls: string[] = []
    const charge = Effect.sync(() => { calls.push("charge") }).pipe(V.operation("charge"))
    const save = Effect.suspend(() => {
      calls.push("save")
      return calls.length === 2 ? Effect.fail("offline") : Effect.succeed("receipt")
    }).pipe(V.operation("save"))

    const checkout = charge.pipe(
      V.andThen(save.pipe(V.retry({ times: 1 }))),
      V.assertAtMost("charge", 1),
    )
    expect(calls).toEqual([])
    expect(yield* checkout).toBe("receipt")
    expect(calls).toEqual(["charge", "save", "save"])
  }),
)
