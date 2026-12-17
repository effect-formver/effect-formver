import { expect, it } from "@effect/vitest"
import { Effect } from "effect"
import * as V from "effect-formver"
import * as fc from "fast-check"

// One charge followed, if approved, by up to three attempts to save.
const attempt = fc.record({
  approved: fc.boolean(),
  saves: fc.array(fc.boolean(), { minLength: 3, maxLength: 3 }),
})
const exhausted = { approved: true, saves: [false, false, false] }

it("nested retries stop at the first saved receipt and skip saves after a decline", () =>
  fc.assert(fc.property(fc.tuple(attempt, attempt, attempt), async (plan) => {
    const calls: string[] = []
    let round = -1
    let saveIndex = 0
    const charge = Effect.suspend(() => {
      calls.push("charge")
      saveIndex = 0
      return plan[++round].approved ? Effect.succeed("paid") : Effect.fail("declined")
    }).pipe(V.operation("charge"))
    const save = Effect.suspend(() => {
      calls.push("save")
      return plan[round].saves[saveIndex++] ? Effect.succeed("saved") : Effect.fail("offline")
    }).pipe(V.operation("save"))

    const checkout = charge.pipe(
      V.andThen(save.pipe(V.retry({ times: 2 }))),
      V.retry({ times: 2 }),
      V.assertExactly("charge", 3, { on: "failure" }),
      V.assertAtLeast("save", 1, { on: "success" }),
      V.assertAtMost("save", 9),
    )
    const outcome = await Effect.runPromise(Effect.match(checkout, {
      onSuccess: value => value,
      onFailure: error => error,
    }))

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
  }), {
    numRuns: 100,
    examples: [[[exhausted, exhausted, exhausted]]],
  }),
)
