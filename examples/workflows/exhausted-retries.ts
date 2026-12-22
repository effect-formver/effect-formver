import { Effect } from "effect"
import * as V from "@effect-formver/effect-formver"

let attempts = 0
const read = Effect.suspend(() => {
  attempts++
  return Effect.fail("unavailable")
}).pipe(V.operation("read"))
const publish = Effect.succeed("published").pipe(V.operation("publish"))

// read always fails. A failed run exhausts all three attempts and skips publish.
const refresh = read.pipe(
  V.retry({ times: 2 }),
  V.andThen(publish),
  V.verify({
    read: { exactly: 3, on: "failure" },
    publish: { never: true },
  }),
)

// @ts-expect-error No successful completion exists to check.
refresh.pipe(V.verify({ publish: { atLeast: 1, on: "success" } }))

const outcome = await Effect.runPromise(Effect.match(refresh.effect, {
  onFailure: error => error,
  onSuccess: status => status,
}))
console.log(outcome, attempts) // unavailable 3
