import { expect, it } from "@effect/vitest"
import { Effect, Schema } from "effect"
import * as V from "@effect-formver/effect-formver"

// One charge followed, if approved, by up to three attempts to save.
const Attempt = Schema.Struct({
  approved: Schema.Boolean,
  saves: Schema.Tuple([Schema.Boolean, Schema.Boolean, Schema.Boolean]),
})
const Plan = Schema.Tuple([Attempt, Attempt, Attempt])

function checkCheckout(plan: typeof Plan.Type) {
  return Effect.gen(function* () {
    const calls: string[] = []
    let round = 0
    let current = plan[0]
    let saveIndex = 0
    const charge = Effect.suspend(() => {
      calls.push("charge")
      saveIndex = 0
      const next = plan[round++]
      if (!next) throw new Error("Unexpected extra attempt")
      current = next
      return current.approved ? Effect.succeed("paid") : Effect.fail("declined")
    }).pipe(V.operation("charge"))
    const save = Effect.suspend(() => {
      calls.push("save")
      return current.saves[saveIndex++] ? Effect.succeed("saved") : Effect.fail("offline")
    }).pipe(V.operation("save"))

    const checkout = charge.pipe(
      V.andThen(save.pipe(V.retry({ times: 2 }))),
      V.retry({ times: 2 }),
      V.assertExactly("charge", 3, { on: "failure" }),
      V.assertAtLeast("save", 1, { on: "success" }),
      V.assertAtMost("save", 9),
    )
    const outcome = yield* Effect.match(checkout.effect, {
      onSuccess: value => value,
      onFailure: error => error,
    })

    // Derive the expected trace directly from the plan, without using Effect.
    const expected: string[] = []
    let result = "declined"
    for (const { approved, saves } of plan) {
      expected.push("charge")
      result = approved ? "offline" : "declined"
      if (!approved) continue
      const firstSuccess = saves.indexOf(true)
      expected.push(...Array(firstSuccess < 0 ? saves.length : firstSuccess + 1).fill("save"))
      if (firstSuccess >= 0) {
        result = "saved"
        break
      }
    }
    expect({ calls, outcome }).toEqual({ calls: expected, outcome: result })
  })
}

it.effect.prop(
  "nested retries stop at the first saved receipt and skip saves after a decline",
  { plan: Plan },
  ({ plan }) => checkCheckout(plan),
  { arbitrary: { runs: 100 } },
)

it.effect("three approved charges can exhaust all nine saves", () => {
  const exhausted = { approved: true, saves: [false, false, false] } as const
  return checkCheckout([exhausted, exhausted, exhausted])
})
