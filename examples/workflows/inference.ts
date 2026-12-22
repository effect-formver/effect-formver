import { Effect } from "effect"
import * as V from "@effect-formver/effect-formver"

// Hover the exported types. No assertions or runtime inspection are needed.
const payment = Effect.suspend(() =>
  process.argv.includes("--decline") ? Effect.fail("declined" as const) : Effect.succeed(42)
)
let attempts = 0
const save = (id: number) => Effect.suspend(() =>
  ++attempts === 1 ? Effect.fail("offline" as const) : Effect.succeed(`receipt ${id}`)
)

const native = payment.pipe(Effect.flatMap(save), Effect.retry({ times: 2 }))
export type Native = V.Infer<typeof native> // operations: unknown

const checkout = payment.pipe(
  V.operation("charge"),
  V.flatMap(id => save(id).pipe(V.operation("save"), V.retry({ times: 2 }))),
)

export type Facts = V.Infer<typeof checkout>
export type Save = Facts["operations"]["save"] // 0..3 calls, since a decline skips save
export type OnSuccess = V.Infer<typeof checkout, "success">["operations"]["save"] // 1..3

// Moving the retry changes the inferred facts. An explicit rule can reject it.
const retryAll = payment.pipe(
  V.operation("charge"),
  V.flatMap(id => save(id).pipe(V.operation("save"))),
  V.retry({ times: 2 }),
)
export type ChargeLimit = V.Infer<typeof retryAll>["operations"]["charge"]["max"] // 3
// @ts-expect-error A retry can invoke charge again.
retryAll.pipe(V.verify({ charge: { atMost: 1 } }))

console.log(await Effect.runPromise(Effect.match(checkout, {
  onSuccess: receipt => receipt,
  onFailure: error => error,
})), { attempts })
