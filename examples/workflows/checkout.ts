import { Effect, pipe } from "effect"
import * as V from "effect-formver"

const charge = Effect.sync(() => console.log("charge")).pipe(V.operation("charge"))
let attempts = 0
const save = Effect.suspend(() => {
  console.log("save", ++attempts)
  return attempts === 1 ? Effect.fail("offline") : Effect.succeed("receipt saved")
}).pipe(V.operation("save"))

export const chargeOnce = V.assertAtMost("charge", 1)
export const checkout = pipe(
  charge,
  V.andThen(save.pipe(V.retry({ times: 1 }))),
  chargeOnce,
  V.assertAtLeast("save", 1, { on: "success" }),
  V.assertExactly("save", 2, { on: "failure" }),
)

// Move retry outside andThen to see the compiler reject chargeOnce.
export type CheckoutCalls = V.Calls<typeof checkout>

console.log(await Effect.runPromise(checkout))
