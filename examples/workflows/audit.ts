import { Effect } from "effect"
import * as V from "@effect-formver/effect-formver"

let attempts = 0
const charge = Effect.suspend(() => {
  attempts++
  return Effect.fail("declined")
}).pipe(V.operation("charge", { atMost: 1 }))

// A native retry drops the static evidence. The label still runs on each attempt.
const native = charge.pipe(Effect.retry({ times: 1 }))
const report = await Effect.runPromise(native.pipe(V.audit()))
console.log(report.outcome, attempts, report.violations) // failure, 2, atMost violated

// Run again with a fresh budget. The second call is blocked before attempts changes.
attempts = 0
const guarded = native.pipe(
  V.enforce(),
  Effect.catchTag("VerificationError", error => Effect.succeed(error.report.outcome)),
)
console.log(await Effect.runPromise(guarded), attempts) // blocked, 1

