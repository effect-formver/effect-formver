import { expect, it } from "@effect/vitest"
import { Effect, Schema } from "effect"
import * as V from "@effect-formver/effect-formver"

const Attempt = Schema.Struct({ readFails: Schema.Boolean, auditFails: Schema.Boolean })
const Plan = Schema.Tuple([Attempt, Attempt])

function expected(plan: typeof Plan.Type, perAttempt: boolean) {
  const calls: string[] = []
  let result: string | number = "read"
  for (const { readFails, auditFails } of plan) {
    calls.push("read")
    if (!readFails) calls.push("audit:42")
    if (perAttempt) calls.push("release")
    result = readFails ? "read" : auditFails ? "audit" : 42
    if (result === 42) break
  }
  if (!perAttempt) calls.push("release")
  return { calls, result }
}

it.effect.prop(
  "cleanup preserves the result and runs once per attempt or once per run",
  { plan: Plan },
  ({ plan }) => Effect.gen(function* () {
    for (const perAttempt of [true, false]) {
      const calls: string[] = []
      let attempt = 0
      let current = plan[0]
      const read = Effect.suspend(() => {
        calls.push("read")
        const next = plan[attempt++]
        if (!next) throw new Error("Unexpected extra attempt")
        current = next
        return current.readFails ? Effect.fail("read") : Effect.succeed({ id: 42 })
      }).pipe(V.operation("read"))
      const release = Effect.sync(() => calls.push("release")).pipe(V.operation("release"))
      const body = read.pipe(
        V.map(row => row.id),
        V.tap(id => Effect.suspend(() => {
          calls.push(`audit:${id}`)
          return current.auditFails ? Effect.fail("audit") : Effect.succeed("recorded")
        }).pipe(V.operation("audit"))),
      )
      const run = perAttempt
        ? body.pipe(V.ensuring(release), V.retry({ times: 1 }), V.verify({
          release: { exactly: 2, on: "failure" },
        }))
        : body.pipe(V.retry({ times: 1 }), V.ensuring(release), V.verify({
          release: { exactly: 1 },
        }))
      const result = yield* Effect.match(run.effect, {
        onSuccess: id => id,
        onFailure: error => error,
      })
      expect({ calls, result }).toEqual(expected(plan, perAttempt))
    }
  }),
  { arbitrary: { runs: 50 } },
)
