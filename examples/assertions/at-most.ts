import { Effect } from "effect"
import * as V from "@effect-formver/effect-formver"

const charge = Effect.succeed("paid").pipe(V.operation("charge"))
let attempts = 0
const save = Effect.suspend(() =>
  ++attempts === 1 ? Effect.fail("busy") : Effect.succeed("saved")
).pipe(V.operation("save"))

// Retrying only save leaves charge outside the retry loop.
const once = V.verify({ charge: { atMost: 1 } })
const safe = charge.pipe(V.andThen(save.pipe(V.retry({ times: 1 }))), once)

// @ts-expect-error Retrying the whole sequence could charge twice.
charge.pipe(V.andThen(save), V.retry({ times: 1 }), once)

console.log(await Effect.runPromise(safe.effect), attempts) // saved 2
