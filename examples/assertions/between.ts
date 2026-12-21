import { Effect } from "effect"
import * as V from "@effect-formver/effect-formver"

// Two retries allow three invocations including the first attempt.
let attempts = 0
const fetchPage = Effect.suspend(() =>
  ++attempts < 3 ? Effect.fail("timeout") : Effect.succeed("loaded")
).pipe(V.operation("fetchPage"), V.retry({ times: 2 }))

// Both endpoints count. Success can occur on any attempt.
const checked = fetchPage.pipe(V.verify({
  fetchPage: { atLeast: 1, atMost: 3, on: "success" },
}))
// @ts-expect-error A third attempt is possible.
fetchPage.pipe(V.verify({ fetchPage: { atLeast: 1, atMost: 2 } }))

console.log(await Effect.runPromise(checked.effect), attempts) // loaded 3
