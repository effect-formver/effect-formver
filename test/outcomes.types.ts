import { expectTypeOf } from "vitest"
import { Effect, pipe } from "effect"
import * as V from "@effect-formver/effect-formver"

declare const payment: Effect.Effect<number, "declined">
declare const receipt: Effect.Effect<string, "offline">
const charge = payment.pipe(V.operation("charge"))
const save = receipt.pipe(V.operation("save"))
const checkout = charge.pipe(V.andThen(save))

checkout.pipe(V.assertAtLeast("charge", 1))
// @ts-expect-error A declined charge can skip saving.
checkout.pipe(V.assertAtLeast("save", 1))

checkout.pipe(V.assertAtLeast("save", 1, { on: "success" }))
// @ts-expect-error A typed failure can occur before save starts.
checkout.pipe(V.assertAtLeast("save", 1, { on: "failure" }))

const log = Effect.succeed("logged").pipe(V.operation("log"))
// @ts-expect-error An infallible operation has no typed failure to check.
log.pipe(V.assertAtLeast("log", 1, { on: "failure" }))

const retriedSave = save.pipe(V.retry({ times: 2 }))
retriedSave.pipe(V.assertAtLeast("save", 3, { on: "failure" }))
// @ts-expect-error The first save can succeed.
retriedSave.pipe(V.assertAtLeast("save", 2, { on: "success" }))

const notify = charge.pipe(V.andThen(log), V.retry({ times: 1 }))
notify.pipe(V.assertAtMost("log", 0, { on: "failure" }))
notify.pipe(V.assertAtMost("log", 1))

// @ts-expect-error Charge can succeed and saving can fail on both attempts.
checkout.pipe(V.retry({ times: 1 }), V.assertAtMost("save", 1, { on: "failure" }))

pipe(checkout, V.assertExactly("charge", 1))
// @ts-expect-error A successful retry may have taken one or two attempts.
save.pipe(V.retry({ times: 1 }), V.assertExactly("save", 1, { on: "success" }))

notify.pipe(V.assertNever("log", { on: "failure" }))
// @ts-expect-error Logging runs on successful completion.
notify.pipe(V.assertNever("log"))

// A forbidden operation may be absent from the entire workflow.
checkout.pipe(V.assertNever("refund"))

retriedSave.pipe(V.assertBetween("save", 1, 3))
// @ts-expect-error The lower bound is inclusive and a first-attempt success is possible.
retriedSave.pipe(V.assertBetween("save", 2, 3))
// @ts-expect-error The final attempt can still fail.
retriedSave.pipe(V.assertBetween("save", 1, 2, { on: "failure" }))

charge.pipe(V.retry({ times: 63 }), V.assertExactly("charge", 64, { on: "failure" }))

// An infallible final step cannot trigger a retry of itself.
expectTypeOf<V.Calls<typeof notify>>().toEqualTypeOf<{ charge: 2; log: 1 }>()

// An existing four-argument annotation carries only an upper bound.
const annotated: V.Tracked<string, "offline", never, ["save"]> = save
expectTypeOf<V.Calls<typeof annotated>>().toEqualTypeOf<{ save: 1 }>()
annotated.pipe(V.assertAtMost("save", 1))
// @ts-expect-error A trace alone gives no lower bound.
annotated.pipe(V.assertAtLeast("save", 1))

// A variable can also omit the selection. In that case all completions count.
declare const maybeSuccess: { on: "success" } | undefined
// @ts-expect-error A decline skips save when no options are supplied.
checkout.pipe(V.assertAtLeast("save", 1, maybeSuccess))
declare const maybeFailure: { on: "failure" } | undefined
// @ts-expect-error A successful run logs when no options are supplied.
notify.pipe(V.assertNever("log", maybeFailure))
// @ts-expect-error A failed charge skips the log when no options are supplied.
notify.pipe(V.assertImplies("charge", "log", maybeSuccess))
declare const selection: "success" | "failure"
// @ts-expect-error The failure selection is impossible.
log.pipe(V.assertExactly("log", 1, { on: selection }))
log.pipe(V.assertExactly("log", 1, undefined))
checkout.pipe(V.assertAtLeast<"save", 1, "success">("save", 1, { on: "success" }))
// @ts-expect-error The optional selector can request a nonexistent failure.
log.pipe(V.assertExactly("log", 1, maybeFailure))
log.pipe(V.assertExactly("log", 1, maybeSuccess))
