import { Effect } from "effect"
import { expectTypeOf } from "vitest"
import * as V from "@effect-formver/effect-formver"

declare const payment: Effect.Effect<{ id: number }, "declined", "gateway">
declare const audit: (id: number) => Effect.Effect<void, "offline", "log">
declare const unlock: Effect.Effect<void, never, "lock">
const charge = payment.pipe(V.operation("charge", { atMost: 1 }))
const release = unlock.pipe(V.operation("release", { atMost: 1 }))
const checkout = charge.pipe(
  V.map(paid => paid.id),
  V.tap(id => audit(id).pipe(V.operation("audit"))),
  V.ensuring(release),
)
expectTypeOf<Effect.Success<typeof checkout>>().toEqualTypeOf<number>()
expectTypeOf<Effect.Error<typeof checkout>>().toEqualTypeOf<"declined" | "offline">()
expectTypeOf<Effect.Services<typeof checkout>>().toEqualTypeOf<"gateway" | "log" | "lock">()
checkout.pipe(V.verify({
  charge: { before: "release" },
  release: { exactly: 1, on: "failure" },
  audit: { exactly: 1, before: "release", on: "success" },
}))
// @ts-expect-error A payment failure skips audit.
checkout.pipe(V.verify({ audit: { exactly: 1 } }))
// @ts-expect-error An audit failure still triggers cleanup.
checkout.pipe(V.verify({ audit: { never: true, on: "failure" } }))
// @ts-expect-error Mapping the value preserves the charge budget.
charge.pipe(V.map(({ id }) => id), V.retry({ times: 1 }))
// @ts-expect-error A tap cannot repeat a one-call operation.
charge.pipe(V.tap(() => charge))
// @ts-expect-error A finalizer must not introduce a typed failure.
charge.pipe(V.ensuring(audit(1).pipe(V.operation("audit"))))
// @ts-expect-error An untracked finalizer would hide calls.
charge.pipe(V.ensuring(unlock))
// @ts-expect-error An untracked tap would hide calls.
charge.pipe(V.tap(({ id }) => audit(id)))

const read = payment.pipe(V.operation("read"))
read.pipe(V.retry({ times: 1 }), V.ensuring(release), V.assertExactly("release", 1))
// @ts-expect-error Retrying cleanup can release twice.
read.pipe(V.ensuring(release), V.retry({ times: 1 }))
const failed = read.pipe(V.tap(() => Effect.fail("stop").pipe(V.operation("stop"))))
expectTypeOf<V.Infer<typeof failed>["outcomes"]>().toEqualTypeOf<"failure">()

const toId = V.map((paid: { id: number }) => paid.id)
const record = V.tap((id: number) => audit(id).pipe(V.operation("audit")))
expectTypeOf(charge.pipe(toId, record, V.ensuring(release))).toEqualTypeOf<typeof checkout>()

// A non-returning mapper cannot introduce a successful completion.
const stopped = read.pipe(V.map((): never => { throw new Error("defect") }))
expectTypeOf<V.Infer<typeof stopped>["outcomes"]>().toEqualTypeOf<"failure">()

// Inline mapping gives a generic callback its input type from the pipeline.
const identity = <T>(value: T) => value
const unchanged = charge.pipe(V.map(identity))
expectTypeOf<Effect.Success<typeof unchanged>>().toEqualTypeOf<{ id: number }>()
unchanged.pipe(V.assertExactly("charge", 1))

const preserved = V.map(identity)(charge)
expectTypeOf<Effect.Success<typeof preserved>>().toEqualTypeOf<{ id: number }>()
const wrap = <T>(value: T) => ({ wrapped: value })
const wrapped = V.map(charge, wrap)
expectTypeOf<Effect.Success<typeof wrapped>>().toEqualTypeOf<{ wrapped: { id: number } }>()
wrapped.pipe(V.assertExactly("charge", 1))
// @ts-expect-error Data-first mapping does not erase the budget.
wrapped.pipe(V.retry({ times: 1 }))
// @ts-expect-error A typed parameter must match the upstream input.
V.map(charge, (n: number) => n * 2)
const mappedFailure = V.map((): never => { throw new Error("defect") })(charge)
expectTypeOf<Effect.Success<typeof mappedFailure>>().toBeNever()
declare const unsafeMap: (x: unknown) => any
const opaque = V.map(unsafeMap)(charge)
expectTypeOf<Effect.Success<typeof opaque>>().toBeAny()
