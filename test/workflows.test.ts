import { expect, it } from "@effect/vitest"
import { Effect } from "effect"
import * as V from "effect-formver"

it.effect("retrying the selected branch keeps the original choice", () =>
  Effect.gen(function* () {
    const calls: string[] = []
    const mode = Effect.sync(() => {
      calls.push("mode")
      return calls.length === 1
    }).pipe(V.operation("mode"))
    const cache = Effect.suspend(() => {
      calls.push("cache")
      return calls.length === 2 ? Effect.fail("miss") : Effect.succeed("cached")
    }).pipe(V.operation("cache"))
    const network = Effect.sync(() => {
      calls.push("network")
      return "downloaded"
    }).pipe(V.operation("network"))

    const fixed = mode.pipe(
      V.flatMap(offline => (offline ? cache : network).pipe(V.retry({ times: 1 }))),
      V.verify({ mode: { exactly: 1 }, cache: { exclusive: "network" } }),
    )
    expect(yield* fixed.effect).toBe("cached")
    expect(calls).toEqual(["mode", "cache", "cache"])

    calls.length = 0
    const dynamic = mode.pipe(V.flatMap(offline => offline ? cache : network), V.retry({ times: 1 }))
    // @ts-expect-error The second attempt can choose a different source.
    dynamic.pipe(V.verify({ cache: { exclusive: "network" } }))
    expect(yield* dynamic).toBe("downloaded")
    expect(calls).toEqual(["mode", "cache", "mode", "network"])
  }),
)

it.effect("256 read and write attempts fit in one workflow", () =>
  Effect.gen(function* () {
    let reads = 0
    let writes = 0
    const read = Effect.sync(() => ++reads).pipe(V.operation("read", { atMost: 256 }))
    const write = Effect.suspend(() => {
      writes++
      return Effect.fail("offline")
    }).pipe(V.operation("write", { atMost: 256 }))

    const batch = read.pipe(
      V.andThen(write),
      V.retry({ times: 255 }),
      V.verify({ read: { exactly: 256, before: "write" }, write: { exactly: 256 } }),
    )
    const result = yield* Effect.match(batch.effect, {
      onSuccess: () => "unexpected success",
      onFailure: error => error,
    })
    expect({ result, reads, writes }).toEqual({ result: "offline", reads: 256, writes: 256 })
  }),
)
