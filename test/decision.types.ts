import { Effect } from "effect"
import { expectTypeOf } from "vitest"
import * as V from "@effect-formver/effect-formver"

declare const config: Effect.Effect<{ offline: boolean; id: number }, "config", "env">
declare const cache: (id: number) => Effect.Effect<string, "miss", "disk">
declare const fetch: (id: number) => Effect.Effect<number, "busy", "network">
const mode = config.pipe(V.operation("mode"))
const read = mode.pipe(
  V.decide(input => input.offline),
  V.branch({
    onTrue: input => cache(input.id).pipe(V.operation("cache")),
    onFalse: input => fetch(input.id).pipe(V.operation("fetch")),
  }),
)
const pages = read.pipe(
  V.branch({
    onTrue: cached => cache(cached.length).pipe(V.operation("cache")),
    onFalse: fetched => fetch(fetched + 1).pipe(V.operation("fetch")),
  }),
  V.endDecision,
)
expectTypeOf<Effect.Success<typeof pages>>().toEqualTypeOf<string | number>()
expectTypeOf<Effect.Error<typeof pages>>().toEqualTypeOf<"config" | "miss" | "busy">()
expectTypeOf<Effect.Services<typeof pages>>().toEqualTypeOf<"env" | "disk" | "network">()
pages.pipe(V.verify({
  mode: { before: "cache", exactly: 1 },
  cache: { atMost: 2, exclusive: "fetch" },
  fetch: { atMost: 2, exclusive: "cache" },
}))
// @ts-expect-error Both successful reads can come from the cache.
pages.pipe(V.assertAtMost("cache", 1, { on: "success" }))
// @ts-expect-error An outer retry can make a fresh decision.
pages.pipe(V.retry({ times: 1 }), V.assertExclusive("cache", "fetch"))
// @ts-expect-error A config failure happens before either callback runs.
pages.pipe(V.assertAtLeast("fetch", 1, { on: "failure" }))

const mark = Effect.succeed(1).pipe(V.operation("mark", { atMost: 1 }))
const skip = Effect.succeed(1).pipe(V.operation("skip"))
const start = mode.pipe(V.decide(input => input.offline), V.branch({ onTrue: () => mark, onFalse: () => skip }))
// Each path marks once, in a different callback.
start.pipe(
  V.branch({ onTrue: () => skip, onFalse: () => mark }),
  V.endDecision,
  V.verify({ mark: { exactly: 1, on: "success" } }),
)
// @ts-expect-error The same path could spend the one-call contract twice.
start.pipe(V.branch({ onTrue: () => mark, onFalse: () => skip }))
// @ts-expect-error A decision is required.
mode.pipe(V.branch({ onTrue: () => mark, onFalse: () => skip }))
// @ts-expect-error A mapper can change the flag, invalidating the decision.
start.pipe(V.map(value => value), V.branch({ onTrue: () => mark, onFalse: () => skip }))
// @ts-expect-error Neither branch can hide untracked operations.
start.pipe(V.branch({ onTrue: () => Effect.succeed(1), onFalse: () => skip }))
declare const raw: any
// @ts-expect-error A branch needs known workflow evidence.
start.pipe(V.branch({ onTrue: () => raw, onFalse: () => skip }))
// @ts-expect-error A decision cannot restore erased evidence.
V.decide((n: number) => n > 0)(raw)
// @ts-expect-error Closing a decision cannot restore erased evidence.
V.endDecision(raw)
