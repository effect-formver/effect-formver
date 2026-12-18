import { Effect } from "effect"
import * as V from "effect-formver"

const charge = Effect.sync(() => {
  console.log("charge")
  return { id: "pay-42" }
}).pipe(V.operation("charge"))

function saveReceipt(id: string) {
  let attempts = 0
  return Effect.suspend(() => {
    console.log("save", id, ++attempts)
    return attempts === 1 ? Effect.fail("offline") : Effect.succeed(`saved ${id}`)
  }).pipe(V.operation("save"), V.retry({ times: 1 }))
}

export const chargeOnce = V.assertAtMost("charge", 1)
export const checkout = charge.pipe(
  V.flatMap(payment => saveReceipt(payment.id)),
  chargeOnce,
  V.assertBefore("charge", "save"),
  V.assertImplies("charge", "save", { on: "success" }),
  V.assertExactly("save", 2, { on: "failure" }),
)

export type CheckoutCalls = V.Calls<typeof checkout> // { charge: 1; save: 2 }
console.log(await Effect.runPromise(checkout.effect))
