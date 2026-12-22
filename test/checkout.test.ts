import { expect, it } from "@effect/vitest"
import { Effect } from "effect"
import * as V from "@effect-formver/effect-formver"

it.effect("charges once and passes the payment ID to both save attempts", () =>
  Effect.gen(function* () {
    const calls: string[] = []
    const charge = Effect.sync(() => {
      calls.push("charge")
      return { id: 42 }
    }).pipe(V.operation("charge", { atMost: 1 }))
    const checkout = charge.pipe(
      V.flatMap(payment => Effect.suspend(() => {
        calls.push(`save ${payment.id}`)
        return calls.length === 2 ? Effect.fail("offline") : Effect.succeed("receipt")
      }).pipe(V.operation("save", { atMost: 2 }), V.retry({ times: 1 }))),
      V.verify({
        charge: { before: "save" },
        save: { atLeast: 1, on: "success" },
      }),
    )
    expect(calls).toEqual([])
    expect(yield* checkout.effect).toBe("receipt")
    expect(calls).toEqual(["charge", "save 42", "save 42"])
  }),
)

it.effect("recovers a typed save failure with a refund for that payment", () =>
  Effect.gen(function* () {
    const checkout = Effect.succeed({ id: 42 }).pipe(
      V.operation("charge"),
      V.flatMap(({ id }) => Effect.fail({ id, reason: "offline" }).pipe(V.operation("save"))),
      V.catch(error => Effect.succeed(error.id).pipe(V.operation("refund"))),
      V.assertExactly("refund", 1, { on: "success" }),
    )
    expect(yield* checkout.effect).toBe(42)
  }),
)
