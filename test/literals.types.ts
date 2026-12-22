import { Effect } from "effect"
import { expectTypeOf } from "vitest"
import * as V from "@effect-formver/effect-formver"

enum Op { Charge = "charge", Save = "save" }
const charge = Effect.succeed(1).pipe(V.operation(Op.Charge, { atMost: 1 }))
const save = Effect.succeed("saved").pipe(V.operation("save"))
const checkout = charge.pipe(V.andThen(save))
expectTypeOf<V.Calls<typeof checkout>>().toEqualTypeOf<{ charge: 1; save: 1 }>()
checkout.pipe(V.assertExactly("charge", 1), V.assertBefore(Op.Charge, Op.Save))
checkout.pipe(V.verify({ charge: { before: Op.Save }, [Op.Save]: { implies: "charge" } }))
// @ts-expect-error The enum and its underlying string label the same call.
charge.pipe(V.assertNever("charge"))
// @ts-expect-error Plain and enum spellings share a single budget.
charge.pipe(V.andThen(Effect.succeed(1).pipe(V.operation("charge"))))
// @ts-expect-error Both operations run.
checkout.pipe(V.assertExclusive("charge", Op.Save))
// @ts-expect-error Both operations run.
checkout.pipe(V.verify({ [Op.Charge]: { exclusive: Op.Save } }))
// @ts-expect-error A relation needs two distinct operations.
V.assertBefore(Op.Charge, "charge")
// @ts-expect-error Changing spelling cannot create a second operation.
checkout.pipe(V.verify({ [Op.Charge]: { implies: "charge" } }))

enum Retries { None = 0, Once = 1 }
// TypeScript permits a number variable at a numeric enum member boundary.
const configured: number = Number("1")
const unsafe = (times: Retries.None, budget: Retries.Once) => {
  // @ts-expect-error The runtime value can be nonzero.
  V.retry({ times })
  // @ts-expect-error A numeric enum can hide a stricter contract.
  V.operation("charge", { atMost: budget })
  // @ts-expect-error The runtime requirement could be zero.
  charge.pipe(V.verify({ charge: { exactly: budget } }))
  // @ts-expect-error Explicit assertions require plain literal counts too.
  V.assertAtMost("charge", budget)
  // @ts-expect-error Either endpoint can be unsound.
  V.assertBetween("charge", times, 1)
}
unsafe(configured, Number("0"))
