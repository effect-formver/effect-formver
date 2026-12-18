import { it } from "@effect/vitest"
import { Schema } from "effect"
import { checkTypes } from "./check-types"

function checkBudget(inner: number, outer: number) {
  const maximum = (inner + 1) * (outer + 1)
  checkTypes(`
    import { Effect } from "effect"
    import * as V from "effect-formver"

    declare const request: Effect.Effect<string, "timeout">
    const workflow = request.pipe(
      V.operation("request", { atMost: ${maximum} }),
      V.retry({ times: ${inner} }),
      V.retry({ times: ${outer} }),
    )
    workflow.pipe(V.assertAtMost("request", ${maximum}))
    workflow.pipe(V.assertExactly("request", ${maximum}, { on: "failure" }))
    // @ts-expect-error All attempts may fail, so one fewer is insufficient.
    workflow.pipe(V.assertAtMost("request", ${maximum - 1}))
    ${maximum > 1 ? `
    const limited = V.operation("request", { atMost: ${maximum - 1} })
    // @ts-expect-error The same violation is caught without an assertion.
    request.pipe(limited, V.retry({ times: ${inner} }), V.retry({ times: ${outer} }))
    ` : ""}
  `)
}

// A single fallible leaf nested under two retry policies fits in 8 x 8 calls.
const Retries = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 7 }))

it.prop(
  "nested retry exhaustion reaches exactly the product of the attempt counts",
  { inner: Retries, outer: Retries },
  ({ inner, outer }) => checkBudget(inner, outer),
  { timeout: 30_000, arbitrary: { runs: 12 } },
)

it("zero retries allow exactly one attempt", () => checkBudget(0, 0))
it("nested retries can reach the 64-call limit", () => checkBudget(7, 7))
