import { Effect } from "effect"
import * as V from "@effect-formver/effect-formver"

// A decline skips both save and refund. Only recover failures of the save.
for (const plan of ["decline", "offline", "ok"]) {
  const charge = Effect.suspend(() =>
    plan === "decline" ? Effect.fail("declined") : Effect.succeed({ id: "pay-42" })
  ).pipe(V.operation("charge"))

  const checkout = charge.pipe(
    V.flatMap(({ id }) => Effect.suspend(() =>
      plan === "offline" ? Effect.fail("offline") : Effect.succeed(`saved ${id}`)
    ).pipe(
      V.operation("save"),
      V.catch(reason => Effect.succeed(`refunded ${id} after ${reason}`).pipe(V.operation("refund", { atMost: 1 }))),
    )),
    V.verify({
      save: { before: "refund" },
      refund: { never: true, on: "failure" },
    }),
  )

  // A successful recovery is a successful workflow. An ordinary save also succeeds.
  // @ts-expect-error Successful saves need no refund.
  checkout.pipe(V.verify({ save: { implies: "refund", on: "success" } }))

  console.log(await Effect.runPromise(Effect.match(checkout.effect, {
    onFailure: reason => reason,
    onSuccess: result => result,
  })))
}
