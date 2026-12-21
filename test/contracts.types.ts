import { Effect } from "effect"
import { expectTypeOf } from "vitest"
import * as V from "@effect-formver/effect-formver"

declare const payment: Effect.Effect<number, "declined", "gateway">
const charge = V.operation("charge", { atMost: 1 })
const paid = payment.pipe(charge)
expectTypeOf<V.Calls<typeof paid>>().toEqualTypeOf<{ charge: 1 }>()
// @ts-expect-error A retry after a decline could invoke charge twice.
paid.pipe(V.retry({ times: 1 }))

declare const receipt: Effect.Effect<string, "offline", "store">
const save = V.operation("save", { atMost: 3 })
const saving = receipt.pipe(save)
const checkout = paid.pipe(V.andThen(saving.pipe(V.retry({ times: 2 }))))
expectTypeOf<V.Calls<typeof checkout>>().toEqualTypeOf<{ charge: 1; save: 3 }>()
checkout.pipe(V.assertBefore("charge", "save"))
// @ts-expect-error Retrying the entire sequence can repeat a successful charge.
paid.pipe(V.andThen(saving), V.retry({ times: 1 }))
// @ts-expect-error The same label shares its budget across both steps.
paid.pipe(V.andThen(paid))
// @ts-expect-error The right-hand step's budget counts earlier calls too.
payment.pipe(V.operation("charge"), V.andThen(paid))

const saveId = V.flatMap((id: number) => Effect.succeed(id).pipe(save))
const saved = paid.pipe(saveId, V.retry({ times: 0 }))
expectTypeOf<V.Infer<typeof saved>["operations"]["save"]["max"]>().toEqualTypeOf<1>()
// @ts-expect-error The callback repeats a one-call operation.
paid.pipe(V.flatMap(id => Effect.succeed(id).pipe(charge)))
// @ts-expect-error The step returned by the callback brings its own budget.
paid.pipe(V.flatMap(() => saving), V.andThen(receipt.pipe(V.operation("save"), V.retry({ times: 2 }))))
// @ts-expect-error An enclosing retry still sees the upstream contract.
paid.pipe(V.flatMap(() => saving), V.retry({ times: 1 }))

// A declined charge counts, even if the fallback succeeds.
const fallback = V.catch((reason: "declined") => Effect.succeed(reason).pipe(charge))
// @ts-expect-error The failure handler cannot charge a second time.
paid.pipe(fallback)
const recovered = paid.pipe(V.catch(() => saving))
// @ts-expect-error A failed recovery permits retrying the original charge.
recovered.pipe(V.retry({ times: 1 }))

const audit = V.operation("audit", { atMost: 1 })
const record = receipt.pipe(audit)
const logged = paid.pipe(V.matchEffect({
  onSuccess: () => record,
  onFailure: () => record,
}))
// Only one handler runs. The shared budget survives either choice.
expectTypeOf<V.Calls<typeof logged>>().toEqualTypeOf<{ charge: 1; audit: 1 }>()
// @ts-expect-error An additional audit would exceed the handler's budget.
logged.pipe(V.andThen(receipt.pipe(V.operation("audit"))))
// @ts-expect-error One possible handler invokes charge a second time.
paid.pipe(V.matchEffect({ onSuccess: () => record, onFailure: () => paid }))

// A non-failing operation cannot consume a retry. An unchosen handler
// cannot consume a second invocation either.
Effect.succeed(1).pipe(charge, V.retry({ times: 4 }), V.catch(() => paid))
// @ts-expect-error A weaker declaration cannot relax the existing budget.
paid.pipe(V.andThen(payment.pipe(V.operation("charge", { atMost: 3 }))))

declare const dynamic: number
declare const ambiguous: 1 | 2
// @ts-expect-error A single leaf already consumes one call.
V.operation("charge", { atMost: 0 })
const bulkCharge = V.operation("charge", { atMost: 257 })
payment.pipe(bulkCharge, V.retry({ times: 256 }))
// @ts-expect-error The shared budget still rejects an extra attempt.
payment.pipe(bulkCharge, V.retry({ times: 257 }))
// @ts-expect-error A runtime number is not a static contract.
V.operation("charge", { atMost: dynamic })
// @ts-expect-error A union is not a single declared limit.
V.operation("charge", { atMost: ambiguous })

// A helper that widens only the contract name must not silently drop it.
function widen<P extends { success: Record<string, 1[]>; failure: Record<string, 1[]> }>(
  value: V.Tracked<number, "declined", "gateway", ["charge"], P, { name: string; atMost: 1 }>,
) {
  return value
}
// @ts-expect-error The contract could still refer to charge.
widen(paid).pipe(V.retry({ times: 1 }))

// A wrapper may preserve the label while widening the limit.
const uncertain: V.Tracked<number, "declined", "gateway", ["charge"],
  { success: { charge: [1] }; failure: { charge: [1] } }, { name: "charge"; atMost: 1 | 2 }
> = paid
// @ts-expect-error The original one-call contract still applies.
uncertain.pipe(V.retry({ times: 1 }))
