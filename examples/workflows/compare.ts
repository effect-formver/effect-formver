// #region setup
import { Effect } from "effect"
import * as V from "@effect-formver/effect-formver"

const payment = Effect.succeed("paid")
let attempts = 0
const save = Effect.suspend(() =>
  ++attempts === 1 ? Effect.fail("offline") : Effect.succeed("saved")
).pipe(V.operation("save"))
// #endregion setup

// #region verify
const checked = payment.pipe(
  V.operation("charge"),
  V.andThen(save.pipe(V.retry({ times: 1 }))),
  V.verify({ charge: { atMost: 1 } }),
)

console.log(await Effect.runPromise(checked.effect))
// #endregion verify

attempts = 0

// #region operation
const charge = V.operation("charge", { atMost: 1 })
const checkout = payment.pipe(
  charge,
  V.andThen(save.pipe(V.retry({ times: 1 }))),
)

console.log(await Effect.runPromise(checkout))
// #endregion operation

// Keep the error suppressions outside the snippets readers copy.
// #region verify-rejected
const retried = payment.pipe(
  V.operation("charge"),
  V.andThen(save),
  V.retry({ times: 1 }),
)

// #endregion verify-rejected
// @ts-expect-error A second charge is possible.
// #region verify-rejected
retried.pipe(V.verify({ charge: { atMost: 1 } }))
// #endregion verify-rejected

{
  // #region operation-rejected
  const charge = V.operation("charge", { atMost: 1 })
  const order = payment.pipe(
    charge,
    V.andThen(save),
  )

  // #endregion operation-rejected
  // @ts-expect-error A second charge is possible.
  // #region operation-rejected
  order.pipe(V.retry({ times: 1 }))
  // #endregion operation-rejected
}
