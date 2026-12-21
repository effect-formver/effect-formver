import { Effect } from "effect"
import { expectTypeOf } from "vitest"
import * as V from "@effect-formver/effect-formver"

declare const payment: Effect.Effect<number, "declined", "gateway">
declare const receipt: Effect.Effect<string, "offline", "store">
const charge = V.operation("charge", { atMost: 1 })
const save = receipt.pipe(V.operation("save"), V.retry({ times: 1 }))
const checkout = payment.pipe(charge, V.andThen(save))
const checked = checkout.pipe(V.verify({
  charge: { atMost: 1 },
  save: { atLeast: 1, on: "success" },
}))
expectTypeOf(checked.effect).toEqualTypeOf<typeof checkout>()
// @ts-expect-error A declined charge skips save even when the charge rule passes.
checkout.pipe(V.verify({ charge: { atMost: 1 }, save: { atLeast: 1 } }))

const requireSave = V.verify({ save: { atLeast: 1, atMost: 2, on: "success" } })
checked.pipe(requireSave)
// @ts-expect-error A passing minimum cannot hide an exceeded maximum.
checkout.pipe(V.verify({ save: { atLeast: 0, atMost: 1 } }))
// @ts-expect-error Successful checkout might take two saves.
checkout.pipe(V.verify({ save: { exactly: 1, on: "success" } }))
save.pipe(V.verify({ save: { exactly: 2, on: "failure" } }))
const send = Effect.succeed("sent").pipe(V.operation("send"))
const delivery = payment.pipe(charge, V.andThen(send))
delivery.pipe(V.verify({ send: { never: true, on: "failure" } }))
// @ts-expect-error Approval reaches send.
delivery.pipe(V.verify({ send: { never: true } }))
// @ts-expect-error An infallible step has no failure outcome to verify.
send.pipe(V.verify({ send: { never: true, on: "failure" } }))

const handled = payment.pipe(charge, V.matchEffect({
  onSuccess: () => save,
  onFailure: () => send,
}))
handled.pipe(V.verify({
  charge: { before: "save" },
  save: { exclusive: "send", implies: "charge" },
}))
// @ts-expect-error A decline is handled by send without a save.
handled.pipe(V.verify({ send: { implies: "save" } }))
// @ts-expect-error A save cannot precede the first charge.
handled.pipe(V.verify({ save: { before: "charge" } }))
// @ts-expect-error A successful payment can invoke both operations.
handled.pipe(V.verify({ charge: { exactly: 1, exclusive: "save" } }))

// Reject misspelled names and empty rules, including prohibitions.
// @ts-expect-error "saves" is not a label in this workflow.
checkout.pipe(V.verify({ saves: { never: true } }))
// @ts-expect-error Extra fields cannot silently disappear.
checkout.pipe(V.verify({ save: { atMost: 2, atLeest: 1 } }))
// @ts-expect-error Selecting an outcome alone checks nothing.
checkout.pipe(V.verify({ save: { on: "failure" } }))
// @ts-expect-error An empty map cannot verify anything.
checkout.pipe(V.verify({}))
// @ts-expect-error A relationship needs two distinct labels.
checkout.pipe(V.verify({ charge: { implies: "charge" } }))
// @ts-expect-error A misspelled target isn't a valid relationship.
checkout.pipe(V.verify({ charge: { before: "saves" } }))
declare const limit: 1 | 2
// @ts-expect-error Require one concrete limit, even if both are possible counts.
save.pipe(V.verify({ save: { exactly: limit } }))

// @ts-expect-error A checked workflow still prevents accidental retry.
checked.pipe(Effect.retry({ times: 1 }))

declare const alternatives:
  | { save: { atMost: 2 } }
  | { save: { atMost: 2 }; charge: { never: true } }
// @ts-expect-error A shared passing rule cannot mask another branch's violation.
checkout.pipe(V.verify(alternatives))

// A helper may check only one branch before returning it to the caller.
declare const fastPath: boolean
const mixed = fastPath ? send : send.pipe(V.andThen(send), V.assertExactly("send", 2))
V.assertAtLeast("send", 1)(mixed)
mixed.pipe(V.verify({ send: { atLeast: 1, atMost: 2 } }))
// @ts-expect-error The checked branch can still run send twice.
V.assertAtMost("send", 1)(mixed)
// @ts-expect-error The open branch only sends once.
mixed.pipe(V.verify({ send: { exactly: 2 } }))
