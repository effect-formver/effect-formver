// #region solution
import { Effect } from "effect"
import * as V from "@effect-formver/effect-formver"

// #region setup
const payment = Effect.suspend(() =>
  process.argv.includes("--decline")
    ? Effect.fail("declined")
    : Effect.succeed("paid")
)
let attempts = 0
const save = Effect.suspend(() =>
  ++attempts === 1 ? Effect.fail("offline") : Effect.succeed("saved")
).pipe(V.operation("save"))
// #endregion setup

// #region budget
const charge = V.operation("charge", { atMost: 1 })
// #endregion budget

// #region retrySave
const checkout = payment.pipe(
  charge,
  V.andThen(save.pipe(V.retry({ times: 1 }))),
)
// #endregion retrySave

// #region success
const checked = checkout.pipe(V.verify({
  save: { atLeast: 1, on: "success" },
}))
// #endregion success

const result = await Effect.runPromise(Effect.match(checked.effect, {
  onSuccess: value => value,
  onFailure: error => error,
}))
console.log(result, attempts)
// #endregion solution

// Other choices from the lesson. A plain label is valid but carries no limit.
{
  // #region label
  const charge = V.operation("charge")
  // #endregion label
  void payment.pipe(charge, V.andThen(save), V.retry({ times: 1 }))
}

// @ts-expect-error Retrying both steps can charge twice.
// #region retryAll
payment.pipe(charge, V.andThen(save), V.retry({ times: 1 }))
// #endregion retryAll

// @ts-expect-error A decline skips the save.
// #region all
checkout.pipe(V.verify({ save: { atLeast: 1 } }))
// #endregion all
