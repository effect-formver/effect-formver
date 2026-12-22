import { expect, it } from "@effect/vitest"
import { Cause, Context, Deferred, Effect, Exit, Result, Schema } from "effect"
import * as V from "@effect-formver/effect-formver"

it.effect("parallel starts both children and reports failures in input order", () =>
  Effect.gen(function* () {
    const ready = yield* Deferred.make<void>()
    const calls: string[] = []
    const left = Effect.gen(function* () {
      yield* Deferred.await(ready)
      calls.push("left")
      return yield* Effect.fail("left")
    }).pipe(V.operation("left"))
    const right = Effect.gen(function* () {
      calls.push("right")
      yield* Deferred.succeed(ready, undefined)
      return yield* Effect.fail("right")
    }).pipe(V.operation("right"))
    const batch = V.parallel([left, right]).pipe(
      V.verify({ left: { exactly: 1 }, right: { exactly: 1 } }),
    )
    const result = yield* Effect.result(batch.effect)
    expect(result).toEqual(Result.fail("left"))
    expect(calls).toEqual(["right", "left"])
  }))

it.effect("parallel takes a snapshot of the input tuple", () =>
  Effect.gen(function* () {
    const item = Effect.succeed(42).pipe(V.operation("item"))
    const steps = [item] as const
    const job = V.parallel(steps).pipe(V.assertExactly("item", 1))
    Object.assign(steps, { 1: item })
    expect(yield* job.effect).toEqual([42])
  }))

const Pair = Schema.Struct({ leftFails: Schema.Boolean, rightFails: Schema.Boolean })
const Plan = Schema.Tuple([Pair, Pair, Pair])

it.effect.prop("parallel retries wait for both typed results and preserve input order", { plan: Plan },
  ({ plan }) => Effect.gen(function* () {
    let left = 0
    let right = 0
    const first = Effect.suspend(() => {
      const pair = plan[left++]
      if (!pair) throw new Error("Extra left attempt")
      return pair.leftFails ? Effect.fail("left") : Effect.succeed(1)
    }).pipe(V.operation("read", { atMost: 6 }))
    const second = Effect.suspend(() => {
      const pair = plan[right++]
      if (!pair) throw new Error("Extra right attempt")
      return pair.rightFails ? Effect.fail("right") : Effect.succeed(2)
    }).pipe(V.operation("read"))
    const job = V.parallel([first, second]).pipe(
      V.retry({ times: 2 }),
      V.verify({ read: { exactly: 6, on: "failure" } }),
    )
    const result = yield* Effect.match(job.effect, { onSuccess: values => values, onFailure: error => error })
    const success = plan.findIndex(pair => !pair.leftFails && !pair.rightFails)
    const attempts = success === -1 ? 3 : success + 1
    expect({ left, right, result }).toEqual({
      left: attempts, right: attempts,
      result: success === -1 ? (plan[2].leftFails ? "left" : "right") : [1, 2],
    })
  }), { arbitrary: { runs: 50 } })

it.effect("service, error and result transformations keep their Effect semantics", () =>
  Effect.gen(function* () {
    class Repo extends Context.Service<Repo, { message: string }>()("test/Repo") {}
    const request = Effect.flatMap(Repo, repo => Effect.fail(repo.message)).pipe(
      V.operation("read"), V.provideService(Repo, { message: "offline" }), V.mapError(error => error.length),
    )
    expect(yield* request.pipe(V.result)).toEqual(Result.fail(7))
    const exit = yield* Effect.exit(request.pipe(V.orDie))
    expect(Exit.isFailure(exit) && Cause.hasDies(exit.cause)).toBe(true)
  }))
