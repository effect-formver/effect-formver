import { Effect } from "effect"
import * as V from "@effect-formver/effect-formver"

for (const approved of [true, false]) {
  const calls: string[] = []
  const charge = Effect.suspend(() => {
    calls.push("charge")
    return approved ? Effect.succeed("paid") : Effect.fail("declined")
  }).pipe(V.operation("charge"))
  const save = Effect.sync(() => calls.push("save")).pipe(V.operation("save"))
  const checkout = charge.pipe(V.andThen(save))

  // "all" is the default. A declined charge still counts as an invocation.
  const checked = checkout.pipe(V.verify({
    charge: { atLeast: 1 },
    save: { atLeast: 1, on: "success" },
  }))

  // @ts-expect-error A decline skips saving.
  checkout.pipe(V.verify({ save: { atLeast: 1, on: "failure" } }))
  // @ts-expect-error "all" includes that same failure.
  checkout.pipe(V.verify({ save: { atLeast: 1, on: "all" } }))

  const outcome = await Effect.runPromise(Effect.match(checked.effect, {
    onSuccess: () => "approved",
    onFailure: error => error,
  }))
  console.log(outcome, calls) // approved [charge, save] or declined [charge]
}
