import { Effect, pipe } from "effect"
import { expectTypeOf } from "vitest"
import * as V from "@effect-formver/effect-formver"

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

// A long workflow keeps both counts and ordering after the short trace is compacted.
const batch = checkout.pipe(V.retry({ times: 255 }))
batch.pipe(V.verify({
  charge: { exactly: 256, before: "save", on: "failure" },
  save: { atMost: 256 },
}))
expectTypeOf<V.Calls<typeof batch>>().toEqualTypeOf<{ charge: 256; save: 256 }>()
expectTypeOf<V.Infer<typeof batch>["operations"]["save"]["max"]>().toEqualTypeOf<256>()
batch.pipe(V.andThen(charge), V.assertAtMost("charge", 257))
const nestedBatch = batch.pipe(V.retry({ times: 255 }))
nestedBatch.pipe(V.verify({
  charge: { exactly: 65_536, on: "failure", before: "save" },
  save: { atMost: 65_536 },
}))
// @ts-expect-error The last failure can use every attempt.
nestedBatch.pipe(V.assertAtMost("charge", 65_535))
charge.pipe(V.retry({ times: 256 }), V.assertExactly("charge", 257, { on: "failure" }))

// An unreachable step consumes no capacity, even if it has the same name.
Effect.fail("declined").pipe(
  V.operation("charge"), V.retry({ times: 255 }), V.andThen(charge),
  V.verify({ charge: { exactly: 256 } }),
)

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

// A widened slot may alias another operation, even without any type casts.
const mixed: V.Tracked<number, "Declined", { readonly gateway: true }, ["charge", string]> = twice
// @ts-expect-error The second label could also be charge.
mixed.pipe(V.verify({ charge: { atMost: 1 } }))
expectTypeOf<V.Infer<typeof mixed>["operations"]>().toBeUnknown()
const pattern: V.Tracked<number, "Declined", { readonly gateway: true }, ["charge", `ch${string}`]> = twice
// @ts-expect-error A template pattern can also match charge.
pattern.pipe(V.assertAtMost("charge", 1))
const unnamed: V.Tracked<number, "Declined", { readonly gateway: true }, [string]> = charge
// @ts-expect-error A broad key cannot hide a charge before a one-call budget.
unnamed.pipe(V.andThen(payment.pipe(V.operation("charge", { atMost: 1 }))))

// An annotation may retain only part of the path counts.
const partial: V.Tracked<string, "Declined" | "Offline", { readonly gateway: true } | { readonly store: true },
  ["charge", "save"], { success: { charge: [1] }; failure: { charge: [1] } }
> = checkout
// @ts-expect-error Omitting save from the annotation does not prove it never ran.
partial.pipe(V.verify({ save: { never: true } }))
partial.pipe(V.assertAtMost("save", 1))

// Keeping the event history alone cannot make an incomplete count map exact.
const partialHistory: V.Tracked<string, never, never, ["a", "b"], {
  success: { a: [1] } & V.History<["a", "b"]>
  failure: never
}> = Effect.succeed("a").pipe(V.operation("a"), V.andThen(Effect.succeed("b").pipe(V.operation("b"))))
// @ts-expect-error The retained history does not prove zero calls to b.
partialHistory.pipe(V.assertNever("b"))

function widenLabels<P extends { success: Record<string, 1[]>; failure: Record<string, 1[]> }>(
  value: V.Tracked<number, "Declined", { readonly gateway: true }, string[], P>,
) {
  return value
}
const wideCharge = widenLabels(charge)
wideCharge.pipe(V.retry({ times: 255 }), V.assertAtMost("charge", 256))
// @ts-expect-error The preserved counts still include charge, even though the labels are widened.
wideCharge.pipe(V.retry({ times: 256 }), V.assertAtMost("charge", 256))
// @ts-expect-error A 257th charge is possible after a full set of attempts.
wideCharge.pipe(V.retry({ times: 255 }), V.andThen(charge), V.assertAtMost("charge", 256))
expectTypeOf<V.Calls<typeof wideCharge>>().toEqualTypeOf<{ charge: 1 }>()
// @ts-expect-error A widened label list cannot make a misspelling a known operation.
wideCharge.pipe(V.verify({ chagre: { never: true } }))
// @ts-expect-error A relation must also refer to known operations.
wideCharge.pipe(V.assertExclusive("charge", "chagre"))

function widenToPattern<P extends { success: Record<string, 1[]>; failure: Record<string, 1[]> }>(
  value: V.Tracked<number, "Declined", { readonly gateway: true }, [`ch${string}`], P>,
) {
  return value
}
const patternCharge = widenToPattern(charge)
expectTypeOf<V.Infer<typeof patternCharge>["operations"]["charge"]["max"]>().toEqualTypeOf<1>()
// @ts-expect-error A pattern does not introduce new operations.
patternCharge.pipe(V.verify({ chagre: { never: true } }))

// A string index signature admits a map with only charge, even though a
// lookup of save on that same type produces [1].
const indexed: V.Tracked<string, "Declined" | "Offline", { readonly gateway: true } | { readonly store: true },
  ["charge", "save"], {
    success: Record<string, [1]> & V.History<["charge", "save"]>
    failure: Record<string, [1]> & V.History<"charge" | ["charge", "save"]>
  }
> = checkout
// @ts-expect-error A decline still skips save.
indexed.pipe(V.verify({ save: { exactly: 1 } }))
indexed.pipe(V.assertAtMost("save", 1))
