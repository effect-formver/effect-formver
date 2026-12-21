import { Effect } from "effect"
import * as V from "@effect-formver/effect-formver"

// Reuse these labels in any tracked workflow. The limit applies per run.
export const charge = V.operation("charge", { atMost: 1 })
export const save = V.operation("save", { atMost: 3 })

const payment = Effect.sync(() => {
  console.log("charge")
  return "pay-42"
})
let attempts = 0
const receipt = Effect.suspend(() => {
  console.log("save", ++attempts)
  return attempts < 3 ? Effect.fail("offline") : Effect.succeed("saved")
})

// The save has three attempts. No trailing assertions are needed.
export const checkout = payment.pipe(
  charge,
  V.andThen(receipt.pipe(save, V.retry({ times: 2 }))),
)

// @ts-expect-error Retrying both steps can invoke charge twice.
payment.pipe(charge, V.andThen(receipt.pipe(save)), V.retry({ times: 1 }))

console.log(await Effect.runPromise(checkout))
