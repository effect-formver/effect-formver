import { expect, it } from "@effect/vitest"
import { Effect, Schema } from "effect"
import * as V from "@effect-formver/effect-formver"

const Attempt = Schema.Struct({ cached: Schema.Boolean, fail: Schema.Boolean })
const Plan = Schema.Tuple([Attempt, Attempt, Attempt])

it.effect("captured handler methods keep their original receiver", () =>
  Effect.gen(function* () {
    const handlers = {
      fallback: Effect.succeed(42).pipe(V.operation("fallback")),
      onTrue() { return this.fallback },
      onFalse() { return this.fallback },
      onSuccess() { return this.fallback },
      onFailure() { return this.fallback },
    }
    const failed = Effect.fail("offline").pipe(V.operation("read"))
    expect(yield* failed.pipe(V.matchEffect(handlers))).toBe(42)
    const select = V.branch(handlers)
    for (const flag of [true, false]) {
      const decision = Effect.succeed(flag).pipe(V.operation("mode"), V.decide(value => value))
      expect(yield* decision.pipe(select, V.endDecision)).toBe(42)
    }
  }))

it.effect("branch and matchEffect retain the callbacks supplied when creating a reusable step", () =>
  Effect.gen(function* () {
    let calls = 0
    const charge = Effect.sync(() => ++calls)
    const once = charge.pipe(V.operation("charge", { atMost: 1 }))
    const plain = charge.pipe(V.operation("charge"))
    const twice = () => plain.pipe(V.andThen(plain))
    const branches = { onTrue: () => once, onFalse: () => once }
    const handlers = { onSuccess: () => once, onFailure: () => once }
    const select = V.branch(branches)
    const handle = V.matchEffect(handlers)
    Object.assign(branches, { onTrue: twice, onFalse: twice })
    Object.assign(handlers, { onSuccess: twice, onFailure: twice })
    for (const flag of [false, true]) {
      const input = Effect.succeed(flag).pipe(V.operation("mode"))
      const selected = input.pipe(V.decide(value => value), select, V.endDecision, V.assertExactly("charge", 1))
      yield* selected.effect
      const start = flag ? Effect.succeed(true) : Effect.fail("declined")
      const matched = start.pipe(V.operation("mode"), handle, V.assertExactly("charge", 1))
      yield* matched.effect
    }
    expect(calls).toBe(4)
  }))

it.effect.prop("a decision survives separate callbacks and is renewed only on retry", { plan: Plan },
  ({ plan }) => Effect.gen(function* () {
    const calls: string[] = []
    let decisions = 0
    const mode = Effect.sync(() => {
      const attempt = plan[decisions]
      if (!attempt) throw new Error("Unexpected extra attempt")
      return attempt
    }).pipe(V.operation("mode"))

    const step = (name: "cache" | "network", attempt: typeof Attempt.Type, page: number) =>
      Effect.suspend(() => {
        calls.push(`${name}:${page}`)
        return page === 2 && attempt.fail ? Effect.fail("busy") : Effect.succeed(attempt)
      })
    const page = (n: number) => V.branch({
      onTrue: (attempt: typeof Attempt.Type) => step("cache", attempt, n).pipe(V.operation("cache")),
      onFalse: (attempt: typeof Attempt.Type) => step("network", attempt, n).pipe(V.operation("network")),
    })
    const body = mode.pipe(
      V.decide(attempt => {
        decisions++
        return attempt.cached
      }),
      page(1),
      page(2),
      V.endDecision,
    )
    body.pipe(V.verify({ cache: { exclusive: "network" } }))
    const job = body.pipe(V.retry({ times: 2 }), V.verify({
      mode: { atMost: 3, before: "cache" },
      cache: { atMost: 6 },
      network: { atMost: 6 },
    }))
    const result = yield* Effect.match(job.effect, { onSuccess: a => a.cached, onFailure: e => e })

    const expected: string[] = []
    let outcome: string | boolean = "busy"
    for (const attempt of plan) {
      const name = attempt.cached ? "cache" : "network"
      expected.push(`${name}:1`, `${name}:2`)
      if (!attempt.fail) {
        outcome = attempt.cached
        break
      }
    }
    expect({ calls, result, decisions }).toEqual({
      calls: expected, result: outcome, decisions: expected.length / 2,
    })
  }), { arbitrary: { runs: 80 } })
