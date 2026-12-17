import { Effect } from "effect"

declare const charge: Effect.Effect<void, string>
declare const saveReceipt: Effect.Effect<void, string>

export const workflow = Effect.retry(
  Effect.andThen(charge, saveReceipt),
  { times: 1 },
)
