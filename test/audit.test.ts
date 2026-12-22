import { expect, it } from "@effect/vitest"
import { Cause, Context, Deferred, Effect, Exit, Fiber, Result, Scope, Supervisor, Tracer } from "effect"
import { TestClock } from "effect/testing"
import * as V from "@effect-formver/effect-formver"

it.effect("audit sees native retries, including a declared budget erased from the type", () =>
  Effect.gen(function* () {
    const payment = Effect.fail("declined").pipe(V.operation("charge", { atMost: 1 }))
    const native = payment.pipe(Effect.retry({ times: 1 }), Effect.mapError(error => error.length))
    const report = yield* native.pipe(V.audit({ charge: { exactly: 2, on: "failure" } }))
    expect(report.exit).toEqual(Exit.fail(8))
    expect(report.outcome).toBe("failure")
    expect(report.counts).toEqual({ charge: 2 })
    expect(report.violations).toEqual([{ operation: "charge", rule: "atMost", expected: 1, actual: 2 }])
  }))

it.effect("enforcement blocks the extra call before it can perform a side effect", () =>
  Effect.gen(function* () {
    let calls = 0
    const payment = Effect.suspend(() => {
      calls++
      return Effect.fail("declined")
    }).pipe(V.operation("charge", { atMost: 1 }))
    const result = yield* Effect.result(payment.pipe(Effect.retry({ times: 3 }), V.enforce()))
    expect(calls).toBe(1)
    expect(Result.isFailure(result) && result.failure).toBeInstanceOf(V.VerificationError)
    if (Result.isFailure(result) && result.failure instanceof V.VerificationError) {
      expect(result.failure.report.outcome).toBe("blocked")
      expect(result.failure.report.counts).toEqual({ charge: 1 })
      expect(result.failure.report.violations[0]).toEqual({
        operation: "charge", rule: "atMost", expected: 1, actual: 2,
      })
    }
  }))

it.effect("rules can reject a call before it starts or check a completed run", () =>
  Effect.gen(function* () {
    const calls: string[] = []
    const save = Effect.sync(() => calls.push("save")).pipe(V.operation("save"))
    const charge = Effect.sync(() => calls.push("charge")).pipe(V.operation("charge"))
    const wrong = Effect.andThen(save, charge)
    const report = yield* wrong.pipe(V.audit({
      charge: { before: "save", exclusive: "save" },
      save: { implies: "notify" },
      notify: { atLeast: 1 },
    }))
    expect(report.violations.map(item => item.rule)).toEqual(["before", "exclusive", "implies", "atLeast"])
    calls.length = 0
    const blocked = yield* Effect.result(wrong.pipe(V.enforce({ charge: { before: "save" } })))
    expect(Result.isFailure(blocked)).toBe(true)
    expect(calls).toEqual([])
    const conditional = yield* Effect.result(wrong.pipe(V.enforce({ save: { never: true, on: "success" } })))
    expect(Result.isFailure(conditional)).toBe(true)
    expect(calls).toEqual(["save", "charge"])
    expect(yield* charge.pipe(V.enforce({ charge: { exactly: 1 } }))).toBe(3)
  }))

it.effect("defects and explicit interruption remain distinguishable and run cleanup", () =>
  Effect.gen(function* () {
    const release = Effect.void.pipe(V.operation("release"))
    const defect = Effect.die("boom").pipe(V.operation("work"), V.ensuring(release))
    const report = yield* defect.pipe(V.audit({
      work: { before: "release", on: "defect" },
      release: { exactly: 1, on: "defect" },
    }))
    expect(report.outcome).toBe("defect")
    expect(report.violations).toEqual([])
    expect(report.counts).toEqual({ work: 1, release: 1 })
    const exit = yield* Effect.exit(defect.pipe(V.enforce({ work: { atLeast: 2 } })))
    expect(Exit.isFailure(exit) && Cause.hasDies(exit.cause)).toBe(true)
    const interrupted = yield* Effect.interrupt.pipe(
      V.operation("wait"), Effect.ensuring(release),
      V.audit({ release: { exactly: 1, on: "interrupted" } }),
    )
    expect(interrupted.outcome).toBe("interrupted")
    expect(interrupted.counts).toEqual({ wait: 1, release: 1 })
    expect(interrupted.violations).toEqual([])
  }))

it.effect("an audit timeout waits for interruptible work to release its resources", () =>
  Effect.gen(function* () {
    const ready = yield* Deferred.make<void>()
    const task = Effect.andThen(Deferred.succeed(ready, undefined), Effect.never).pipe(
      V.operation("wait"),
      Effect.ensuring(Effect.void.pipe(V.operation("release"))),
      V.audit({ release: { exactly: 1, on: "timeout" } }, { timeout: "1 second" }),
    )
    const fiber = yield* Effect.forkChild(task)
    yield* Deferred.await(ready)
    yield* TestClock.adjust("1 second")
    const report = yield* Fiber.join(fiber)
    expect(report.outcome).toBe("timeout")
    expect(report.counts).toEqual({ wait: 1, release: 1 })
    expect(report.violations).toEqual([])
  }))

it.effect("a timeout cannot hide a defect in cleanup", () =>
  Effect.gen(function* () {
    const started = yield* Deferred.make<void>()
    const job = Effect.andThen(Deferred.succeed(started, undefined), Effect.never).pipe(
      Effect.ensuring(Effect.die("cleanup failed").pipe(V.operation("release"))),
      V.audit({ release: { exactly: 1, on: "defect" } }, { timeout: "1 second" }),
    )
    const fiber = yield* Effect.forkChild(job)
    yield* Deferred.await(started)
    yield* TestClock.adjust("1 second")
    const report = yield* Fiber.join(fiber)
    expect(report.outcome).toBe("defect")
    expect(Exit.isFailure(report.exit) && Cause.hasDies(report.exit.cause)).toBe(true)
    expect(report.counts).toEqual({ release: 1 })
  }))

it.effect("blocking cleanup preserves the original failure and propagates genuine defects", () =>
  Effect.gen(function* () {
    const cleanup = Effect.void.pipe(V.operation("release"))
    const guard = V.enforce({ release: { never: true } })
    const failure = yield* Effect.fail("offline").pipe(
      Effect.ensuring(cleanup), guard, Effect.result,
    )
    expect(Result.isFailure(failure) && failure.failure).toBeInstanceOf(V.VerificationError)
    if (Result.isFailure(failure) && failure.failure instanceof V.VerificationError) {
      expect(failure.failure.report.outcome).toBe("blocked")
      expect(failure.failure.report.exit).toEqual(Exit.fail("offline"))
    }

    const defect = yield* Effect.die("crash").pipe(Effect.ensuring(cleanup), guard, Effect.exit)
    expect(defect).toEqual(Exit.die("crash"))
  }))

it.effect("external cancellation publishes the final report without swallowing interruption", () =>
  Effect.gen(function* () {
    const ready = yield* Deferred.make<void>()
    const reports: V.AuditReport<unknown, unknown>[] = []
    const job = Effect.andThen(Deferred.succeed(ready, undefined), Effect.never).pipe(
      V.operation("wait"),
      Effect.ensuring(Effect.void.pipe(V.operation("release"))),
      V.audit({ release: { never: true, on: "interrupted" } }, { onReport: report => reports.push(report) }),
    )
    const fiber = yield* Effect.forkChild(job)
    yield* Deferred.await(ready)
    yield* Fiber.interrupt(fiber)
    const exit = yield* Fiber.await(fiber)
    expect(Exit.isFailure(exit) && Cause.hasInterrupts(exit.cause)).toBe(true)
    expect(reports).toHaveLength(1)
    expect(reports[0]?.outcome).toBe("interrupted")
    expect(reports[0]?.counts).toEqual({ wait: 1, release: 1 })
    expect(reports[0]?.violations).toHaveLength(1)
  }))

it.effect("cancelling a timed guard preserves both the interruption and a cleanup defect", () =>
  Effect.gen(function* () {
    const ready = yield* Deferred.make<void>()
    const reports: V.AuditReport<unknown, unknown>[] = []
    const job = Effect.andThen(Deferred.succeed(ready, undefined), Effect.never).pipe(
      Effect.ensuring(Effect.die("cleanup failed").pipe(V.operation("release"))),
      V.enforce({}, { timeout: "1 hour", onReport: report => reports.push(report) }),
    )
    const fiber = yield* Effect.forkChild(job)
    yield* Deferred.await(ready)
    yield* Fiber.interrupt(fiber)
    const exit = yield* Fiber.await(fiber)
    expect(Exit.isFailure(exit) && Cause.hasInterrupts(exit.cause)).toBe(true)
    expect(Exit.isFailure(exit) && exit.cause.reasons.filter(Cause.isDieReason).map(r => r.defect))
      .toEqual(["cleanup failed"])
    expect(reports).toHaveLength(1)
    expect(reports[0]?.outcome).toBe("defect")
    expect(reports[0]?.counts).toEqual({ release: 1 })
    expect(reports[0]?.exit).toEqual(exit)
  }))

it.effect("nested audits observe child fibers and independent runs stay isolated", () =>
  Effect.gen(function* () {
    const task = Effect.succeed(1).pipe(V.operation("item"))
    const run = Effect.all([task, task.pipe(V.audit()), task], { concurrency: "unbounded" }).pipe(
      V.audit({ item: { exactly: 3 } }),
    )
    const runs = yield* Effect.all([run, run], { concurrency: "unbounded" })
    for (const report of runs) {
      expect(report.counts).toEqual({ item: 3 })
      expect(report.violations).toEqual([])
      expect(Exit.isSuccess(report.exit) && report.exit.value[1].counts).toEqual({ item: 1 })
    }
  }))

it.effect("an existing fiber keeps its guard when its service context is replaced", () =>
  Effect.gen(function* () {
    let calls = 0
    const charge = Effect.sync(() => ++calls).pipe(V.operation("charge", { atMost: 1 }))
    const twice = Effect.andThen(charge, charge).pipe(Effect.setContext(Context.empty()))
    const result = yield* twice.pipe(V.enforce(), Effect.result)
    expect(Result.isFailure(result) && result.failure).toBeInstanceOf(V.VerificationError)
    expect(calls).toBe(1)

    // The previous observer has left this fiber. A new run gets its own budget.
    expect(yield* charge.pipe(V.enforce())).toBe(2)
    expect(yield* charge).toBe(3)
  }))

it.effect("a race inherits both the audit and the guard even without a parent fiber", () =>
  Effect.gen(function* () {
    let calls = 0
    const charge = Effect.sync(() => ++calls).pipe(V.operation("charge"))
    const report = yield* Effect.race(charge, Effect.never).pipe(V.audit())
    expect(report.counts).toEqual({ charge: 1 })
    const guarded = Effect.raceFirst(charge, Effect.never).pipe(
      V.enforce({ charge: { never: true } }), Effect.result,
    )
    const result = yield* guarded
    expect(Result.isFailure(result) && result.failure).toBeInstanceOf(V.VerificationError)
    expect(calls).toBe(1)
  }))

it.effect("a finalizer's child inherits the guard active when the scope closes", () =>
  Effect.gen(function* () {
    let calls = 0
    const charge = Effect.sync(() => { calls++ }).pipe(V.operation("charge"))
    const cleared = charge.pipe(Effect.setContext(Context.empty()))
    for (const child of [
      Effect.raceFirst(charge, Effect.never),
      Effect.raceFirst(cleared, Effect.never),
      Effect.flatMap(Effect.forkChild(cleared), Fiber.join),
    ]) {
      const caller: Supervisor.Supervisor = { onStart() {}, onEnd() {}, onBlock() {}, onUnblock() {} }
      const job = (captureEarlierAudit = false) => Effect.gen(function* () {
        const scope = yield* Scope.make()
        const register = Effect.addFinalizer(() => child).pipe(Scope.provide(scope))
        if (captureEarlierAudit) {
          yield* register.pipe(Effect.provideService(Supervisor.Supervisor, caller), V.audit())
        } else {
          yield* register
        }
        return yield* Scope.close(scope, Exit.void).pipe(V.enforce({ charge: { never: true } }), Effect.result)
      })
      const outer = yield* job().pipe(V.audit())
      expect(calls).toBe(0)
      expect(outer.counts).toEqual({})
      expect(Exit.isSuccess(outer.exit) && Result.isFailure(outer.exit.value)
        && outer.exit.value.failure).toBeInstanceOf(V.VerificationError)

      // Restoring a different supervisor, even together with a completed
      // audit, must not hide the new guard from the finalizer's children.
      for (const captureEarlierAudit of [false, true]) {
        const result = yield* job(captureEarlierAudit).pipe(Effect.provideService(Supervisor.Supervisor, caller))
        expect(calls).toBe(0)
        expect(Result.isFailure(result) && result.failure).toBeInstanceOf(V.VerificationError)
      }
    }
  }))

it.effect("a borrowed context cannot keep observing the fiber after the expression ends", () =>
  Effect.gen(function* () {
    const initial = yield* Effect.context()
    const report = yield* Effect.context().pipe(V.audit())
    const captured = yield* report.exit
    yield* Effect.yieldNow.pipe(Effect.provideContext(captured))
    expect(yield* Effect.context()).toBe(initial)
  }))

it.effect("a complete service replacement keeps the guard and respects scoped tracing", () =>
  Effect.gen(function* () {
    const scope = yield* Scope.make()
    const spans: string[] = []
    let depth = 0
    const tracer = (name: string) => Tracer.make({
      span(options) {
        spans.push(name)
        return Tracer.nativeTracer.span(options)
      },
      context(primitive, fiber) {
        depth++
        try { return primitive["~effect/Effect/evaluate"](fiber) }
        finally { depth-- }
      },
    })
    const caller: Supervisor.Supervisor = { onStart() {}, onEnd() {}, onBlock() {}, onUnblock() {} }
    let calls = 0
    const charge = Effect.sync(() => { calls++ }).pipe(V.operation("charge"), V.setContext(Context.empty()))
    const guarded = Effect.gen(function* () {
      yield* Effect.updateServiceScoped(Tracer.Tracer, () => tracer("local"))
      yield* Effect.updateServiceScoped(Supervisor.Supervisor, () => caller)
      yield* Effect.void.pipe(Effect.withSpan("before close"))
      // Leaving the nested audit must restore the exact scoped services.
      const nested = yield* Effect.sync(() => depth).pipe(V.audit())
      expect(nested.exit).toEqual(Exit.succeed(1))
      yield* Effect.exit(Effect.raceFirst(charge, Effect.never))
      yield* Scope.close(scope, Exit.void)
      yield* Effect.void.pipe(Effect.withSpan("after close"))
    }).pipe(Scope.provide(scope), V.enforce({ charge: { never: true } }), Effect.withTracer(tracer("caller")))
    const result = yield* Effect.result(guarded)
    expect(Result.isFailure(result) && result.failure).toBeInstanceOf(V.VerificationError)
    expect(calls).toBe(0)
    expect(spans).toEqual(["local", "caller"])
  }))

it.effect("children inherit the observer alongside a caller's supervisor", () =>
  Effect.gen(function* () {
    const started: number[] = []
    const supervisor: Supervisor.Supervisor = {
      onStart: fiber => { started.push(fiber.id) },
      onEnd() {},
      onBlock() {},
      onUnblock() {},
    }
    const read = Effect.void.pipe(V.operation("read"), Effect.setContext(Context.empty()))
    const job = Effect.all([read, read], { concurrency: "unbounded" })
    const report = yield* job.pipe(V.audit(), Effect.provideService(Supervisor.Supervisor, supervisor))
    expect(report.counts).toEqual({ read: 2 })
    expect(started.length).toBeGreaterThan(0)

    // Install the guard inside a complete context replacement, before the fork.
    const guarded = job.pipe(V.enforce({ read: { atMost: 1 } }), Effect.setContext(Context.empty()))
    const result = yield* Effect.result(guarded)
    expect(Result.isFailure(result) && result.failure).toBeInstanceOf(V.VerificationError)
  }))

it("invalid runtime rules fail before executing a workflow", () => {
  expect(() => V.audit({ a: { exactly: -1 } })).toThrow("exactly requires a non-negative safe integer")
  expect(() => V.enforce({ a: { before: "a" } })).toThrow("Invalid before target")
  expect(() => V.audit(JSON.parse('{"a":{"excatly":1}}'))).toThrow("Unknown rule excatly")
  expect(() => V.enforce({ a: { on: "success" } })).toThrow("Missing rule for a")
  // An object literal with this special key changes the prototype and
  // has no enumerable rules. A computed key is tested below.
  expect(() => V.enforce({ __proto__: { never: true } })).toThrow("Expected a plain object with enumerable string keys")
  expect(() => V.audit(Object.create({ a: { atMost: 0 } }))).toThrow("Expected a plain object with enumerable string keys")
  expect(() => V.enforce({ a: { atMost: 1, [Symbol()]: true } })).toThrow("Expected a plain object with enumerable string keys")
  expect(() => V.audit(Object.defineProperty({}, "a", { value: { never: true } }))).toThrow("Expected a plain object with enumerable string keys")
})

it.effect("verification failures can be handled by tag without catching the original error", () =>
  Effect.gen(function* () {
    const job = Effect.fail("offline").pipe(V.operation("read"))
    const blocked = yield* job.pipe(
      V.enforce({ read: { never: true } }),
      Effect.catchTag("VerificationError", error => Effect.succeed([error.message, error.report.outcome])),
    )
    expect(blocked).toEqual(["read violated never", "blocked"])
    const ordinary = yield* job.pipe(
      V.enforce({ read: { exactly: 1 } }),
      Effect.catchTag("VerificationError", () => Effect.succeed("blocked")),
      Effect.result,
    )
    expect(ordinary).toEqual(Result.fail("offline"))
  }))

it.effect("a recovered guard violation still fails the outer run", () =>
  Effect.gen(function* () {
    for (const recover of ["catchCause", "nested audit", "parallel"] as const) {
      let calls = 0
      const item = Effect.sync(() => ++calls).pipe(V.operation("item"))
      const twice = Effect.andThen(item, item)
      const job = recover === "catchCause" ? twice.pipe(Effect.catchCause(() => Effect.succeed(0)))
        : recover === "nested audit" ? twice.pipe(V.audit()) : Effect.all([item, item, item], { concurrency: "unbounded" })
      const result = yield* Effect.result(job.pipe(V.enforce({ item: { atMost: 1 } })))
      expect(calls).toBe(1)
      expect(Result.isFailure(result) && result.failure).toBeInstanceOf(V.VerificationError)
    }
  }))

it.effect("an ordinary timeout error is still a typed failure", () =>
  Effect.gen(function* () {
    const report = yield* Effect.fail(new Cause.TimeoutError()).pipe(
      V.operation("call"), V.audit({ call: { never: true, on: "failure" } }, { timeout: "1 second" }),
    )
    expect(report.outcome).toBe("failure")
    expect(report.violations).toHaveLength(1)
  }))

it.effect("rule snapshots and counts support labels that overlap object properties", () =>
  Effect.gen(function* () {
    const rules = { ["__proto__"]: { before: "constructor", exactly: 1 } }
    const check = V.audit(rules)
    rules.__proto__.exactly = 0
    const report = yield* Effect.void.pipe(
      V.operation("__proto__"),
      Effect.andThen(Effect.void.pipe(V.operation("constructor"))),
      check,
    )
    expect(report.violations).toEqual([])
    expect(report.counts.__proto__).toBe(1)
    expect(report.counts.constructor).toBe(1)
    expect(Reflect.get(report.counts, "toString")).toBeUndefined()
  }))
