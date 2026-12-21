import { Effect } from "effect"
import * as V from "@effect-formver/effect-formver"

// A final typed failure means every attempt ran. Success can happen sooner.
let attempts = 0
const poll = Effect.suspend(() =>
  ++attempts === 2 ? Effect.succeed("ready") : Effect.fail("pending")
).pipe(V.operation("poll"), V.retry({ times: 2 }))

const checked = poll.pipe(V.verify({ poll: { exactly: 3, on: "failure" } }))
// @ts-expect-error The first or second attempt could succeed.
poll.pipe(V.verify({ poll: { exactly: 3, on: "success" } }))

console.log(await Effect.runPromise(checked.effect), attempts) // ready 2
