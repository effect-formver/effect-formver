import { expect, it } from "@effect/vitest"
import { Effect } from "effect"
import * as V from "@effect-formver/effect-formver"

it("untyped retry options cannot turn a finite workflow into an unlimited retry", () => {
  for (const times of [undefined, -1, 0.5, "2", NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    const options = times === undefined ? {} : { times }
    // @ts-expect-error Simulate JavaScript callers without static checks.
    expect(() => V.retry(options)).toThrow(/non-negative safe integer/)
  }
})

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

it.effect("nested retries can run 1,024 read and write attempts in one workflow", () =>
  Effect.gen(function* () {
    let reads = 0
    let writes = 0
    const read = Effect.sync(() => ++reads).pipe(V.operation("read", { atMost: 1_024 }))
    const write = Effect.suspend(() => {
      writes++
      return Effect.fail("offline")
    }).pipe(V.operation("write", { atMost: 1_024 }))

    const batch = read.pipe(
      V.andThen(write),
      V.retry({ times: 31 }),
      V.retry({ times: 31 }),
      V.verify({ read: { exactly: 1_024, before: "write" }, write: { exactly: 1_024 } }),
    )
    const result = yield* Effect.match(batch.effect, {
      onSuccess: () => "unexpected success",
      onFailure: error => error,
    })
    expect({ result, reads, writes }).toEqual({ result: "offline", reads: 1_024, writes: 1_024 })
  }),
)

it.effect("a preselected read can succeed once or exhaust both attempts", () =>
  Effect.gen(function* () {
    enum Op { Read = "read" }
    for (const online of [true, false]) {
      let attempts = 0
      const read = Effect.suspend(() => {
        attempts++
        return online ? Effect.succeed(42) : Effect.fail("offline")
      }).pipe(V.operation(Op.Read))
      const failed = Effect.suspend(() => {
        attempts++
        return Effect.fail("offline")
      }).pipe(V.operation("read"), V.map(() => 42))
      const selected = (online ? read : failed).pipe(V.retry({ times: 1 }))
      // @ts-expect-error The first branch can succeed before retrying.
      selected.pipe(V.assertExactly("read", 2))
      // @ts-expect-error The enum and the plain label refer to the same operation.
      selected.pipe(V.assertNever(Op.Read))
      const checked = selected.pipe(V.verify({ read: { atLeast: 1, atMost: 2 } }))
      const result = yield* Effect.match(checked.effect, {
        onSuccess: value => value,
        onFailure: error => error,
      })
      expect({ result, attempts }).toEqual(online
        ? { result: 42, attempts: 1 }
        : { result: "offline", attempts: 2 })
    }
  }),
)
