import { Effect, pipe } from "effect"
import { expectTypeOf } from "vitest"
import * as V from "effect-formver"

declare const payment: Effect.Effect<number, "Declined", { readonly gateway: true }>
const charge = pipe(payment, V.operation("charge"))
expectTypeOf<V.Calls<typeof charge>>().toEqualTypeOf<{ charge: 1 }>()

declare const receipt: Effect.Effect<string, "Offline", { readonly store: true }>
const save = receipt.pipe(V.operation("save"))
const checkout = charge.pipe(V.andThen(save))
expectTypeOf<V.Calls<typeof checkout>>().toEqualTypeOf<{ charge: 1; save: 1 }>()
expectTypeOf(checkout).toExtend<Effect.Effect<
  string, "Declined" | "Offline", { readonly gateway: true } | { readonly store: true }
>>()

const twice = charge.pipe(V.andThen(charge))
expectTypeOf<V.Calls<typeof twice>>().toEqualTypeOf<{ charge: 2 }>()

const retryAll = checkout.pipe(V.retry({ times: 1 }))
expectTypeOf<V.Calls<typeof retryAll>>().toEqualTypeOf<{ charge: 2; save: 2 }>()

const chargeOnce = V.assertAtMost("charge", 1)
const safe = pipe(charge, V.andThen(save.pipe(V.retry({ times: 2 }))), chargeOnce)
expectTypeOf<V.Calls<typeof safe>>().toEqualTypeOf<{ charge: 1; save: 3 }>()

// @ts-expect-error Retrying checkout can run charge twice.
retryAll.pipe(chargeOnce)

// @ts-expect-error A typo must not make a budget trivially true.
checkout.pipe(V.assertAtMost("chagre", 1))

declare const retries: number
// @ts-expect-error A runtime retry policy cannot establish a static bound.
V.retry({ times: retries })

declare const retryChoice: 0 | 2
// @ts-expect-error Recursion must not stop at the smallest member of a union.
V.retry({ times: retryChoice })

// @ts-expect-error A runtime budget could be lower than the inferred count.
V.assertAtMost("charge", retries)

declare const dynamic: string
// @ts-expect-error An arbitrary label could alias another operation.
V.operation(dynamic)

// @ts-expect-error Labelling an existing workflow again would erase its counts.
retryAll.pipe(V.operation("charge"))

// @ts-expect-error Refuse an expanded bound over 64 operations before hitting compiler limits.
checkout.pipe(V.retry({ times: 32 }))

const full = charge.pipe(V.retry({ times: 63 }))
// @ts-expect-error Sequencing must enforce the same expansion limit.
full.pipe(V.andThen(save))

const widened: V.Tracked<number, "Declined", { readonly gateway: true }, string[]> = twice
// @ts-expect-error A widened trace must not look like zero calls.
widened.pipe(chargeOnce)

// @ts-expect-error A native combinator no longer carries tracked evidence.
charge.pipe(Effect.retry({ times: 1 }), chargeOnce)

const local = Effect.succeed(1).pipe(V.operation("local"), V.retry({ times: 3 }))
expectTypeOf<V.Calls<typeof local>>().toEqualTypeOf<{ local: 1 }>()

declare const target: "charge" | "save"
// @ts-expect-error A reusable assertion should refer to one named operation.
V.assertAtMost(target, 1)

declare const chooseCharge: boolean
const selected = chooseCharge ? charge : save
const retried = selected.pipe(V.retry({ times: 1 }))
expectTypeOf<V.Calls<typeof retried>>().toEqualTypeOf<{ charge: 0 | 2; save: 0 | 2 }>()

// @ts-expect-error One possible selection retries charge, so one call is insufficient.
retried.pipe(chargeOnce)
const afterSelection = selected.pipe(V.andThen(save))
expectTypeOf<V.Calls<typeof afterSelection>>().toEqualTypeOf<{ charge: 0 | 1; save: 1 | 2 }>()

const nested = retried.pipe(V.retry({ times: 1 }))
expectTypeOf<V.Calls<typeof nested>>().toEqualTypeOf<{ charge: 0 | 4; save: 0 | 4 }>()

// A passed budget closes the workflow. Reopening it must be deliberate.
const checked = checkout.pipe(chargeOnce)
// @ts-expect-error A native retry must not silently invalidate the budget.
checked.pipe(Effect.retry({ times: 1 }))
// @ts-expect-error A tracked retry also belongs before the assertion.
checked.pipe(V.retry({ times: 1 }))
expectTypeOf<V.Calls<typeof checked>>().toEqualTypeOf<{ charge: 1; save: 1 }>()
expectTypeOf(checked.effect).toEqualTypeOf<typeof checkout>()
