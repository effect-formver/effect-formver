import { Effect } from "effect"
import * as V from "@effect-formver/effect-formver"

declare const untyped: any
declare const payment: Effect.Effect<any, "declined">
const charge = payment.pipe(V.operation("charge"))
const start = Effect.succeed(1).pipe(V.operation("start"))

// The payload is opaque, but the callback still returns a tracked charge.
start.pipe(V.flatMap(() => charge), V.verify({ charge: { exactly: 1 } }))
// @ts-expect-error An opaque payment result cannot hide the second call.
charge.pipe(V.andThen(charge), V.verify({ charge: { atMost: 1 } }))
// @ts-expect-error The entire callback result is untyped.
start.pipe(V.flatMap((): any => charge))
// @ts-expect-error An untyped recovery could call charge again.
charge.pipe(V.catch(() => untyped))
// @ts-expect-error Both handlers must preserve evidence.
charge.pipe(V.matchEffect({ onSuccess: () => start, onFailure: () => untyped }))
// @ts-expect-error Cannot label an erased workflow as a fresh leaf.
V.operation("charge")(untyped)
// @ts-expect-error A direct call must check its input too.
V.verify({ charge: { exactly: 1 } })(untyped)
declare const erased: V.Tracked<string, never, never, any>
// @ts-expect-error The operation trace itself was erased.
erased.pipe(V.verify({ charge: { atMost: 1 } }))
// @ts-expect-error A sequence cannot hide the erased trace.
start.pipe(V.andThen(erased))

// @ts-expect-error An operation needs a known label.
V.operation(untyped)
// @ts-expect-error A whole untyped options object also hides the limit.
V.operation("charge", untyped)
// @ts-expect-error A whole untyped options object also hides the retry count.
V.retry(untyped)
// @ts-expect-error Cannot construct a verifier without known rules.
V.verify(untyped)
// @ts-expect-error A nested rule value must be known.
charge.pipe(V.verify({ charge: { exactly: untyped } }))
// @ts-expect-error An unknown outcome cannot narrow the check.
charge.pipe(V.verify({ charge: { exactly: 1, on: untyped } }))
// @ts-expect-error A relation needs a known target.
start.pipe(V.andThen(charge), V.verify({ start: { before: untyped } }))
// @ts-expect-error A legacy assertion also needs a known count.
V.assertExactly("charge", untyped)
// @ts-expect-error A legacy assertion also needs a known outcome.
V.assertAtMost("charge", 1, { on: untyped })
// @ts-expect-error A relation cannot take untyped options.
V.assertBefore("start", "charge", untyped)
// @ts-expect-error A legacy assertion cannot verify an erased workflow.
V.assertNever("charge")(untyped)

declare const erasedCounts: V.Tracked<string, never, never, ["charge"], {
  success: { charge: any }
  failure: never
}>
// @ts-expect-error A known label with an erased count cannot establish an exact count.
erasedCounts.pipe(V.verify({ charge: { exactly: 1 } }))

// A mapped payload can be any. Tap and cleanup must return tracked Effects.
start.pipe(V.map(() => untyped), V.assertExactly("start", 1))
// @ts-expect-error A tap with an erased result can hide another call.
start.pipe(V.tap(() => untyped))
// @ts-expect-error Erased cleanup can hide another call.
start.pipe(V.ensuring(untyped))
// @ts-expect-error Mapping an untyped workflow cannot restore its history.
V.map(() => 1)(untyped)
