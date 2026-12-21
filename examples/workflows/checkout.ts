import { Effect } from "effect"
import * as V from "@effect-formver/effect-formver"

// This limit travels with charge through every tracked composition.
const charge = V.operation("charge", { atMost: 1 })
const payment = Effect.suspend(() => {
  console.log("charge")
  return process.argv.includes("--decline")
    ? Effect.fail("declined")
    : Effect.succeed({ id: "pay-42" })
})

function saveReceipt(id: string) {
  let attempts = 0
  return Effect.suspend(() => {
    console.log("save", id, ++attempts)
    return attempts === 1 ? Effect.fail("offline") : Effect.succeed(`saved ${id}`)
  }).pipe(V.operation("save"), V.retry({ times: 1 }))
}

export const checkout = payment.pipe(
  charge,
  V.flatMap(paid => saveReceipt(paid.id)),
  // A decline skips save. Require a save only for a successful checkout.
  V.verify({ save: { atLeast: 1, on: "success" } }),
)

export type CheckoutCalls = V.Calls<typeof checkout> // { charge: 1; save: 2 }
console.log(await Effect.runPromise(Effect.match(checkout.effect, {
  onSuccess: receipt => receipt,
  onFailure: reason => reason,
})))
