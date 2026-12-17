import { Effect } from "effect"

declare const charge: Effect.Effect<void, string>
declare const saveReceipt: Effect.Effect<void, string>

export const workflow = Effect.andThen(
  charge,
  Effect.retry(saveReceipt, { times: 1 }),
)
