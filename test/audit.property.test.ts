import { expect, it } from "@effect/vitest"
import { Context, Effect, Exit, Fiber, Result, Schema, Scope, Supervisor, Tracer } from "effect"
import * as V from "@effect-formver/effect-formver"

const Plan = Schema.Struct({
  calls: Schema.Array(Schema.Literals(["open", "write", "close"])).check(Schema.isMaxLength(24)),
  limit: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 6 })),
  fails: Schema.Boolean,
})

it.effect.prop("audit and enforcement agree with an independent trace of a native generator",
  { plan: Plan }, ({ plan }) => Effect.gen(function* () {
    const { calls, limit, fails } = plan
    const observed: string[] = []
    const steps = {
      open: Effect.sync(() => observed.push("open")).pipe(V.operation("open")),
      write: Effect.sync(() => observed.push("write")).pipe(V.operation("write")),
      close: Effect.sync(() => observed.push("close")).pipe(V.operation("close")),
    }
    const native = Effect.gen(function* () {
      for (const name of calls) yield* steps[name]
      if (fails) return yield* Effect.fail("offline")
      return "done"
    })

    const report = yield* native.pipe(V.audit({
      open: { before: "write", implies: "close" },
      write: { atMost: limit, exclusive: "close" },
      close: { never: true, on: "failure" },
    }))
    const expected: string[] = []
    const open = calls.indexOf("open")
    const write = calls.indexOf("write")
    const close = calls.indexOf("close")
    if (write >= 0 && (open < 0 || open > write)) expected.push("before")
    if (open >= 0 && close < 0) expected.push("implies")
    if (calls.filter(name => name === "write").length > limit) expected.push("atMost")
    if (write >= 0 && close >= 0) expected.push("exclusive")
    if (fails && close >= 0) expected.push("never")
    expect(report.violations.map(issue => issue.rule)).toEqual(expected)
    expect(report.outcome).toBe(fails ? "failure" : "success")
    expect(observed).toEqual(calls)

    observed.length = 0
    const result = yield* Effect.result(native.pipe(V.enforce({
      open: { before: "write" }, write: { atMost: limit, exclusive: "close" },
    })))
    // The first irreversible violation must stop the effect before the
    // corresponding side effect. No later operation can run in this generator.
    const stop = calls.findIndex((name, index) => {
      const prefix = calls.slice(0, index)
      if (name === "close") return prefix.includes("write")
      return name === "write" && (
        !prefix.includes("open") || prefix.includes("close") || prefix.filter(x => x === "write").length >= limit
      )
    })
    expect(observed).toEqual(stop < 0 ? calls : calls.slice(0, stop))
    if (stop >= 0) {
      expect(Result.isFailure(result) && result.failure).toBeInstanceOf(V.VerificationError)
    } else {
      expect(result).toEqual(fails ? Result.fail("offline") : Result.succeed("done"))
    }
  }), { arbitrary: { runs: 200 } })

const Wrappers = Schema.Array(Schema.Literals(["race", "parallel", "observe", "sequential", "guard"])).check(
  Schema.isMaxLength(7),
)

it.effect.prop("nested observers count each execution once and enforce the outer budget",
  { steps: Wrappers, limit: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 8 })) },
  ({ steps, limit }) => Effect.gen(function* () {
    let calls = 0
    const leaf = Effect.sync(() => { calls++ }).pipe(V.operation("call"), Effect.setContext(Context.empty()))
    let job: Effect.Effect<void, V.VerificationError> = leaf
    let expected = 1
    for (const step of steps) {
      switch (step) {
        case "parallel":
          job = Effect.all([job, job], { concurrency: "unbounded", discard: true })
          expected *= 2
          break
        case "sequential":
          job = Effect.andThen(job, leaf)
          expected++
          break
        case "race":
          job = Effect.raceFirst(job, Effect.never)
          break
        case "observe":
          job = job.pipe(V.audit(), Effect.asVoid)
          break
        case "guard":
          job = job.pipe(V.enforce({ call: { atMost: expected } }))
          break
      }
    }
    const report = yield* job.pipe(V.audit({ call: { exactly: expected } }, { timeout: "2 seconds" }))
    expect(report.counts.call).toBe(expected)
    expect(report.violations).toEqual([])
    expect(calls).toBe(expected)
    calls = 0
    const result = yield* job.pipe(V.enforce({ call: { atMost: limit } }), Effect.result)
    expect(calls).toBe(Math.min(limit, expected))
    expect(Result.isFailure(result)).toBe(expected > limit)
  }), { arbitrary: { runs: 100 } })

it.effect.prop("scope cleanup uses the closing guard even when a child clears its context", {
  child: Schema.Literals(["fork", "race", "parallel"]),
  earlierAudit: Schema.Boolean, customTracer: Schema.Boolean, yieldFirst: Schema.Boolean,
  limit: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 2 })),
}, ({ child, earlierAudit, customTracer, yieldFirst, limit }) => Effect.gen(function* () {
  let calls = 0
  const leaf = Effect.sync(() => { calls++ }).pipe(V.operation("call"), Effect.setContext(Context.empty()))
  const work = yieldFirst ? Effect.andThen(Effect.yieldNow, leaf) : leaf
  const cleanup = child === "fork" ? Effect.flatMap(Effect.forkChild(work), Fiber.join)
    : child === "race" ? Effect.raceFirst(work, Effect.never)
    : Effect.all([work, work], { concurrency: "unbounded", discard: true })
  const scope = yield* Scope.make()
  const caller: Supervisor.Supervisor = { onStart() {}, onEnd() {}, onBlock() {}, onUnblock() {} }
  const register = Effect.addFinalizer(() => cleanup).pipe(
    Scope.provide(scope), Effect.provideService(Supervisor.Supervisor, caller),
  )
  const setup = customTracer ? register.pipe(Effect.withTracer(Tracer.nativeTracer)) : register
  if (earlierAudit) yield* setup.pipe(V.audit(), Effect.flatMap(report => report.exit))
  else yield* setup

  const result = yield* Scope.close(scope, Exit.void).pipe(V.enforce({ call: { atMost: limit } }), Effect.result)
  const total = child === "parallel" ? 2 : 1
  expect(calls).toBe(Math.min(total, limit))
  expect(Result.isFailure(result)).toBe(total > limit)
}), { arbitrary: { runs: 100 } })
