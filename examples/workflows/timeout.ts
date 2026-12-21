import { Effect } from "effect"
import * as V from "@effect-formver/effect-formver"

const release = Effect.void.pipe(V.operation("release"))
const wait = Effect.never.pipe(V.operation("wait"), V.ensuring(release))

// A timeout interrupts the wait. Cleanup finishes before the report is returned.
const report = await Effect.runPromise(wait.pipe(
  V.audit({ release: { exactly: 1, on: "timeout" } }, { timeout: "10 millis" }),
))

console.log(report.outcome, report.counts, report.violations)

