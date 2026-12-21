import { Effect } from "effect"
import { expectTypeOf } from "vitest"
import * as V from "@effect-formver/effect-formver"

declare const state: Effect.Effect<boolean, never, "config">
const check = state.pipe(V.operation("check"))
const cached = Effect.succeed("value").pipe(V.operation("cache"))
const offline = Effect.fail("offline" as const).pipe(V.operation("fetch"))
const load = check.pipe(
  V.flatMap(hit => hit ? cached : offline),
  V.retry({ times: 1 }),
)
expectTypeOf(load).toExtend<Effect.Effect<string, "offline", "config">>()
load.pipe(V.assertAtMost("cache", 1), V.assertExactly("fetch", 2, { on: "failure" }))
// @ts-expect-error A cache miss on the first attempt can become a hit on retry.
load.pipe(V.assertNever("fetch", { on: "success" }))

// Two different failed attempts can precede the successful one.
declare const route: Effect.Effect<"cache" | "network" | "done">
const miss = Effect.fail("miss").pipe(V.operation("cache"))
const done = Effect.succeed("done").pipe(V.operation("done"))
const retried = route.pipe(
  V.operation("route"),
  V.flatMap(source => source === "done" ? done : source === "cache" ? miss : offline),
  V.retry({ times: 3 }),
)
retried.pipe(V.verify({ cache: { atMost: 3, on: "success" }, done: { exactly: 1, on: "success" } }))
// @ts-expect-error A successful run can visit both failed sources before done.
retried.pipe(V.verify({ cache: { exclusive: "fetch", on: "success" } }))

declare const payment: Effect.Effect<{ id: number }, "declined", "gateway">
declare const receipt: (id: number) => Effect.Effect<number, "offline", "storage">
const charge = payment.pipe(V.operation("charge"))
const checkout = charge.pipe(
  V.matchEffect({
    onSuccess: paid => receipt(paid.id).pipe(V.operation("save")),
    onFailure: reason => Effect.succeed(reason).pipe(V.operation("notify")),
  }),
)
expectTypeOf<Effect.Success<typeof checkout>>().toEqualTypeOf<number | "declined">()
expectTypeOf<Effect.Error<typeof checkout>>().toEqualTypeOf<"offline">()
expectTypeOf<Effect.Services<typeof checkout>>().toEqualTypeOf<"gateway" | "storage">()
checkout.pipe(V.assertNever("notify", { on: "failure" }), V.assertExactly("save", 1, { on: "failure" }))
// @ts-expect-error A recovered decline skips the save.
checkout.pipe(V.assertAtLeast("save", 1, { on: "success" }))

// A save requires an earlier charge, even if the save itself fails.
checkout.pipe(V.assertBefore("charge", "save"))
// @ts-expect-error A charge has no prior save.
checkout.pipe(V.assertBefore("save", "charge"))
// @ts-expect-error A notification and a save are on different paths.
checkout.pipe(V.assertBefore("notify", "save"))

// Every saved receipt implies a charge, but declined payments skip saving.
checkout.pipe(V.assertImplies("save", "charge"))
// @ts-expect-error A recovered decline is a successful checkout without save.
checkout.pipe(V.assertImplies("charge", "save", { on: "success" }))
checkout.pipe(V.assertImplies("charge", "save", { on: "failure" }))
// @ts-expect-error Reject unknown labels even if the premise would be vacuous.
checkout.pipe(V.assertImplies("saev", "charge"))
// @ts-expect-error Two distinct operations are required.
checkout.pipe(V.assertImplies("charge", "charge"))

// These handlers are exclusive within an attempt, but a later decline can
// follow a failed save when the entire workflow is retried.
checkout.pipe(V.assertExclusive("save", "notify"))
// @ts-expect-error The two handlers can run on different attempts.
checkout.pipe(V.retry({ times: 1 }), V.assertExclusive("save", "notify"))
load.pipe(V.assertBefore("check", "cache"))
// @ts-expect-error The first attempt can be a cache hit.
load.pipe(V.assertBefore("fetch", "cache"))

// A callback can append a different label even when charge has no capacity left.
const batch = charge.pipe(V.flatMap(({ id }) => receipt(id).pipe(V.operation("save"))))
batch.pipe(V.retry({ times: 31 }), V.assertBefore("charge", "save"), V.assertAtMost("save", 32))
const full = payment.pipe(V.operation("charge", { atMost: 256 }), V.retry({ times: 255 }))
full.pipe(V.flatMap(() => cached), V.assertBefore("charge", "cache"))
// @ts-expect-error Appending another charge can exceed its own limit.
full.pipe(V.flatMap(() => charge))
// @ts-expect-error A callback cannot silently erase untracked invocations.
charge.pipe(V.flatMap(({ id }) => receipt(id)))
// @ts-expect-error Running an ordinary retry after a relation is also unsafe.
batch.pipe(V.assertImplies("save", "charge"), Effect.retry({ times: 1 }))

// Named pipe steps infer their inputs from the callback and preserve the
// specific upstream labels, errors and services when applied.
const savePayment = V.flatMap((paid: { id: number }) => receipt(paid.id).pipe(V.operation("save")))
const notify = V.catch((reason: "declined" | "offline") => Effect.succeed(reason).pipe(V.operation("notify")))
const handle = V.matchEffect({
  onSuccess: (paid: { id: number }) => receipt(paid.id).pipe(V.operation("save")),
  onFailure: (reason: "declined") => Effect.succeed(reason).pipe(V.operation("notify")),
})
const recovered = charge.pipe(savePayment, notify)
recovered.pipe(V.assertBefore("charge", "notify"))
expectTypeOf<Effect.Error<typeof recovered>>().toEqualTypeOf<never>()
expectTypeOf<Effect.Services<typeof recovered>>().toEqualTypeOf<"gateway" | "storage">()
expectTypeOf(charge.pipe(handle)).toEqualTypeOf<typeof checkout>()
// @ts-expect-error A boolean is not a payment.
check.pipe(savePayment)
// @ts-expect-error "offline" is not a decline.
offline.pipe(handle)

const fallback = V.catch(() => cached)
offline.pipe(fallback, V.assertExactly("cache", 1))

// Even when both branches have identical Effect channels, a mapped failure
// must not erase the successful paths of the other branch.
declare const choice: boolean
declare const lookup: Effect.Effect<number, string>
const read = lookup.pipe(V.operation("read"))
const failedRead = Effect.fail("offline").pipe(V.operation("read"), V.map(() => 1))
const selectedRead = choice ? read : failedRead
const reads = selectedRead.pipe(V.retry({ times: 1 }))
reads.pipe(V.assertAtLeast("read", 1, { on: "success" }))
// @ts-expect-error A successful first attempt only runs once.
reads.pipe(V.assertExactly("read", 2))

const selected = choice ? cached : done.pipe(V.map(() => 1))
V.assertAtMost("cache", 1)(selected)
selected.pipe(V.verify({ cache: { atMost: 1 } }), V.assertExclusive("cache", "done"))
// @ts-expect-error One preselected branch runs cache.
selected.pipe(V.verify({ cache: { never: true } }))

// Choosing a leaf once keeps its possible completions together on retry.
declare const query: Effect.Effect<number, "busy", "db">
declare const local: Effect.Effect<string, never, "cache">
const source = choice ? query : local
const request = source.pipe(V.operation("request"))
expectTypeOf<Effect.Success<typeof request>>().toEqualTypeOf<number | string>()
expectTypeOf<Effect.Error<typeof request>>().toEqualTypeOf<"busy">()
expectTypeOf<Effect.Services<typeof request>>().toEqualTypeOf<"db" | "cache">()
expectTypeOf(V.operation("request")(source)).toEqualTypeOf<typeof request>()
const fixed = choice ? Effect.succeed(1) : Effect.fail("offline")
const tried = fixed.pipe(V.operation("request"), V.retry({ times: 2 }))
tried.pipe(V.assertExactly("request", 1, { on: "success" }))
tried.pipe(V.assertExactly("request", 3, { on: "failure" }))
// @ts-expect-error The selected failing leaf can exhaust the retries.
tried.pipe(V.assertExactly("request", 1))

// Existing helpers can annotate two complete alternative traces. Mixing the
// labels at each position would admit a cache/network pair in this annotation.
const start = Effect.succeed(true).pipe(V.operation("start"))
const first = Effect.succeed(1).pipe(V.operation("first"))
const second = Effect.succeed(2).pipe(V.operation("second"))
const correlated: V.Tracked<number, never, never,
  ["start", "first", "first"] | ["start", "second", "second"]
> = start.pipe(V.flatMap(flag =>
  flag ? first.pipe(V.andThen(first)) : second.pipe(V.andThen(second))))
correlated.pipe(V.assertAtMost("first", 2))
