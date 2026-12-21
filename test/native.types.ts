import { Context, Effect, Result } from "effect"
import { expectTypeOf } from "vitest"
import * as V from "@effect-formver/effect-formver"

class Repo extends Context.Service<Repo, { value: number }>()("test/Repo") {}
declare const read: Effect.Effect<number, "missing", Repo | "other">
const request = read.pipe(V.operation("request", { atMost: 1 }))
const resolved = request.pipe(
  V.provideService(Repo, { value: 42 }),
  V.mapError(error => ({ reason: error })),
)
expectTypeOf<Effect.Error<typeof resolved>>().toEqualTypeOf<{ reason: "missing" }>()
expectTypeOf<Effect.Services<typeof resolved>>().toEqualTypeOf<"other">()
resolved.pipe(V.verify({ request: { exactly: 1, on: "failure" } }))
// @ts-expect-error These transformations cannot remove the contract.
resolved.pipe(V.retry({ times: 1 }))
// @ts-expect-error Implementations must satisfy the service.
request.pipe(V.provideService(Repo, { value: "bad" }))

const other = Context.Service<"other", string>("test/other")
const context = Context.make(Repo, { value: 42 }).pipe(Context.add(other, "ready"))
const fromContext = request.pipe(V.setContext(context))
expectTypeOf<Effect.Services<typeof fromContext>>().toBeNever()
fromContext.pipe(V.assertExactly("request", 1))
// @ts-expect-error A replacement context must include all required services.
request.pipe(V.setContext(Context.make(Repo, { value: 42 })))
declare const choose: boolean
// @ts-expect-error Some choices omit a required service.
request.pipe(V.setContext(choose ? context : Context.make(other, "offline")))
// @ts-expect-error The original one-call budget still applies.
fromContext.pipe(V.retry({ times: 1 }))
const plain = read.pipe(V.setContext(context))
expectTypeOf<typeof plain>().toEqualTypeOf<Effect.Effect<number, "missing">>()
// @ts-expect-error Providing a context cannot label a native Effect.
plain.pipe(V.verify({ request: { exactly: 1 } }))

const result = resolved.pipe(V.result, V.retry({ times: 1000 }))
expectTypeOf<Effect.Success<typeof result>>().toEqualTypeOf<Result.Result<number, { reason: "missing" }>>()
expectTypeOf<Effect.Error<typeof result>>().toBeNever()
result.pipe(V.assertExactly("request", 1))
// @ts-expect-error A captured failure is now a successful result.
result.pipe(V.assertExactly("request", 1, { on: "failure" }))
const toDefect = resolved.pipe(V.orDie)
expectTypeOf<Effect.Error<typeof toDefect>>().toBeNever()
toDefect.pipe(V.retry({ times: 1 }), V.assertExactly("request", 1))
const dead = Effect.fail("stop").pipe(V.operation("stop"), V.orDie)
expectTypeOf<V.Infer<typeof dead>["outcomes"]>().toBeNever()
const lost = request.pipe(V.mapError((): never => { throw new Error("defect") }))
expectTypeOf<V.Infer<typeof lost>["outcomes"]>().toEqualTypeOf<"success">()

declare const raw: any
// @ts-expect-error Capturing an erased Effect cannot recover a history.
V.result(raw)
// @ts-expect-error Moving errors to defects requires a tracked Effect.
V.orDie(raw)
// @ts-expect-error Mapping the error cannot infer lost operations.
V.mapError((e: string) => e)(raw)
// @ts-expect-error Service provisioning cannot recover erased evidence.
V.provideService(Repo, { value: 1 })(raw)
// @ts-expect-error The workflow itself must have a known type.
V.setContext(context)(raw)
// @ts-expect-error Untyped data cannot establish that all services are present.
request.pipe(V.setContext(raw))
