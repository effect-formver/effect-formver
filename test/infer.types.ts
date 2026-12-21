import { Effect } from "effect"
import { expectTypeOf } from "vitest"
import * as V from "@effect-formver/effect-formver"

declare const payment: Effect.Effect<number, "declined", "gateway">
declare const receipt: (id: number) => Effect.Effect<string, "offline", "store">

// Native retry placement is erased, even though the two budgets differ.
const native = payment.pipe(Effect.flatMap(receipt))
const retryAll = native.pipe(Effect.retry({ times: 2 }))
const retrySave = payment.pipe(Effect.flatMap(id => receipt(id).pipe(Effect.retry({ times: 2 }))))
expectTypeOf(retryAll).toEqualTypeOf<typeof retrySave>()
expectTypeOf<V.Infer<typeof retrySave>>().toEqualTypeOf<{
  success: string
  error: "declined" | "offline"
  services: "gateway" | "store"
  outcomes: "success" | "failure"
  operations: unknown
}>()

const charge = payment.pipe(V.operation("charge"))
const checkout = charge.pipe(
  V.flatMap(id => receipt(id).pipe(V.operation("save"), V.retry({ times: 2 }))),
)
type All = V.Infer<typeof checkout>["operations"]
type Success = V.Infer<typeof checkout, "success">["operations"]
type Failure = V.Infer<typeof checkout, "failure">["operations"]
expectTypeOf<All["charge"]>().toMatchObjectType<{ min: 1; max: 1 }>()
expectTypeOf<All["save"]>().toMatchObjectType<{ min: 0; max: 3 }>()
expectTypeOf<Success["save"]>().toMatchObjectType<{ min: 1; max: 3 }>()
expectTypeOf<Failure["save"]>().toMatchObjectType<{ min: 0; max: 3 }>()

// A decline skips the save. On success both steps must have been invoked.
expectTypeOf<All["charge"]>().toMatchObjectType<{ before: "save"; implies: never }>()
expectTypeOf<All["save"]>().toMatchObjectType<{ before: never; implies: "charge" }>()
expectTypeOf<Success["charge"]["implies"]>().toEqualTypeOf<"save">()

const handle = charge.pipe(V.matchEffect({
  onSuccess: id => receipt(id).pipe(V.operation("save")),
  onFailure: reason => Effect.succeed(reason).pipe(V.operation("notify")),
}))
type Branches = V.Infer<typeof handle>["operations"]
expectTypeOf<Branches["charge"]["before"]>().toEqualTypeOf<"save" | "notify">()
expectTypeOf<Branches["save"]["exclusive"]>().toEqualTypeOf<"notify">()
const repeated = handle.pipe(V.retry({ times: 1 }))
expectTypeOf<V.Infer<typeof repeated>["operations"]["save"]["exclusive"]>().toBeNever()

// On failure notify is unreachable. Don't suggest vacuous relationships.
type FailedBranches = V.Infer<typeof handle, "failure">["operations"]
expectTypeOf<FailedBranches["notify"]>().toEqualTypeOf<{
  min: 0; max: 0; before: never; implies: never; exclusive: never
}>()
expectTypeOf<FailedBranches["save"]["exclusive"]>().toBeNever()
expectTypeOf<FailedBranches["charge"]["before"]>().toEqualTypeOf<"save">()

// The Effect result type alone permits success, but the tracked left side
// cannot succeed. There is no successful path to report.
const failed = Effect.fail("offline").pipe(V.operation("read"), V.andThen(charge))
expectTypeOf<V.Infer<typeof failed>["outcomes"]>().toEqualTypeOf<"failure">()
expectTypeOf<V.Infer<typeof failed, "success">["operations"]>().toBeNever()
expectTypeOf<V.Infer<typeof Effect.void>["outcomes"]>().toEqualTypeOf<"success">()
expectTypeOf<V.Infer<typeof Effect.never>["outcomes"]>().toBeNever()

const checked = checkout.pipe(V.assertAtMost("charge", 1))
expectTypeOf<V.Infer<typeof checked>>().toEqualTypeOf<V.Infer<typeof checkout>>()
const reopened = checked.effect.pipe(Effect.retry({ times: 1 }))
expectTypeOf<V.Infer<typeof reopened>["operations"]>().toBeUnknown()

// A preselected alternative can skip either operation. Use the widest safe
// interval for each label. Either branch can retry, but never both in one run.
declare const pick: boolean
const selected = pick ? charge : receipt(1).pipe(V.operation("save"))
const retried = selected.pipe(V.retry({ times: 1 }))
expectTypeOf<V.Infer<typeof retried>["operations"]["save"]>().toEqualTypeOf<{
  min: 0; max: 2; before: never; implies: never; exclusive: "charge"
}>()
const widened: V.Tracked<number, "declined", "gateway", string[]> = charge
expectTypeOf<V.Infer<typeof widened>["operations"]>().toBeUnknown()
expectTypeOf<V.Infer<typeof checkout | typeof native>["operations"]>().toBeUnknown()
const unbounded: V.Tracked<number, "declined", "gateway", "charge"[]> = charge
expectTypeOf<V.Infer<typeof unbounded>["operations"]>().toBeUnknown()

// A native fallback loses the counts, but neither branch can succeed.
const cancelled = Effect.fail("cancelled" as const)
type Mixed = typeof failed | typeof cancelled
expectTypeOf<V.Infer<Mixed>["outcomes"]>().toEqualTypeOf<"failure">()
expectTypeOf<V.Infer<Mixed, "success">["operations"]>().toBeNever()
expectTypeOf<V.Infer<Mixed, "failure">["operations"]>().toBeUnknown()
