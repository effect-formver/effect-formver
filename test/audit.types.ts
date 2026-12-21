import { Cause, Effect } from "effect"
import { expectTypeOf } from "vitest"
import * as V from "@effect-formver/effect-formver"

declare const raw: any
declare const source: Effect.Effect<number, "offline", "network">
const native = source.pipe(V.operation("read"), Effect.retry({ times: 3 }))
const audited = native.pipe(V.audit({ read: { atMost: 2, on: "failure" } }))
expectTypeOf<typeof audited>().toEqualTypeOf<Effect.Effect<V.AuditReport<number, "offline">, never, "network">>()
const guarded = native.pipe(V.enforce({ read: { atMost: 2 } }))
expectTypeOf<typeof guarded>().toEqualTypeOf<Effect.Effect<number, "offline" | V.VerificationError, "network">>()
const timed = native.pipe(V.enforce({}, { timeout: "10 seconds" }))
expectTypeOf<Effect.Error<typeof timed>>().toEqualTypeOf<"offline" | V.VerificationError | Cause.TimeoutError>()
// @ts-expect-error Runtime observations cannot re-create a compile-time proof.
guarded.pipe(V.verify({ read: { atMost: 2 } }))
// @ts-expect-error The runtime checker still needs an Effect as its input.
V.audit()(raw)
// @ts-expect-error An untyped input has no known result or service requirements.
V.enforce()(raw)
// @ts-expect-error Only the runtime checker knows about defects.
source.pipe(V.operation("read"), V.verify({ read: { exactly: 1, on: "defect" } }))
// @ts-expect-error The runtime checker rejects unknown outcomes too.
native.pipe(V.audit({ read: { atMost: 2, on: "crash" } }))
