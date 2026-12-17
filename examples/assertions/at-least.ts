import { Effect } from "effect"
import * as V from "effect-formver"

// Run both outcomes. A declined payment ends checkout before save starts.
for (const approved of [true, false]) {
  const calls: string[] = []
  const charge = Effect.suspend(() => {
    calls.push("charge")
    return approved ? Effect.succeed("paid") : Effect.fail("declined")
  }).pipe(V.operation("charge"))
  const save = Effect.sync(() => calls.push("save")).pipe(V.operation("save"))
  const checkout = charge.pipe(V.andThen(save))

  // "all" is the default. Even a declined charge counts as an invocation.
  checkout.pipe(V.assertAtLeast("charge", 1))
  checkout.pipe(V.assertAtLeast("charge", 1, { on: "all" }))

  // Select by the outcome of the whole checkout.
  checkout.pipe(V.assertAtLeast("save", 1, { on: "success" }))
  checkout.pipe(V.assertAtLeast("charge", 1, { on: "failure" }))

  // @ts-expect-error A declined checkout reaches zero saves.
  checkout.pipe(V.assertAtLeast("save", 1, { on: "failure" }))
  // @ts-expect-error "all" includes that same failure.
  checkout.pipe(V.assertAtLeast("save", 1))

  const outcome = await Effect.runPromise(Effect.match(checkout, {
    onSuccess: () => "approved",
    onFailure: error => error,
  }))
  console.log(outcome, calls) // approved [charge, save] or declined [charge]
}
