import { Effect } from "effect"
import * as V from "effect-formver"

// Save and notify are alternative handlers for the result of a charge.
for (const approved of [true, false]) {
  const charge = Effect.suspend(() =>
    approved ? Effect.succeed({ id: 42 }) : Effect.fail("declined")
  ).pipe(V.operation("charge"))

  const checkout = charge.pipe(
    V.matchEffect({
      onSuccess: payment => Effect.succeed(`saved ${payment.id}`).pipe(V.operation("save")),
      onFailure: reason => Effect.succeed(`notified: ${reason}`).pipe(V.operation("notify")),
    }),
    V.assertBefore("charge", "save"), // Save needs a prior charge.
    V.assertImplies("notify", "charge"), // Order doesn't matter for implication.
    V.assertExclusive("save", "notify"), // No completion includes both.
  )

  // @ts-expect-error A decline reaches notify without ever saving.
  checkout.pipe(V.assertImplies("notify", "save"))
  console.log(await Effect.runPromise(checkout.effect))
}
