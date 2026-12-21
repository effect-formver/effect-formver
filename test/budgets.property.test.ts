import { it } from "@effect/vitest"
import { Schema } from "effect"
import { checkTypes } from "./check-types"

function checkBudget(inner: number, outer: number) {
  const maximum = Number((BigInt(inner) + 1n) * (BigInt(outer) + 1n))
  const remaining = Number.MAX_SAFE_INTEGER - maximum
  const tooMany = BigInt(Number.MAX_SAFE_INTEGER) / BigInt(maximum)
  checkTypes(`
    import { Effect } from "effect"
    import * as V from "@effect-formver/effect-formver"

    declare const request: Effect.Effect<string, "timeout">
    const workflow = request.pipe(
      V.operation("request", { atMost: ${maximum} }),
      V.retry({ times: ${inner} }),
      V.retry({ times: ${outer} }),
    )
    workflow.pipe(V.assertAtMost("request", ${maximum}))

    // Erasing either input must invalidate the proof even for a safe pair.
    const config = JSON.parse('{"times":${outer},"limit":${maximum}}')
    // @ts-expect-error An unknown retry count could exceed the generated budget.
    request.pipe(V.operation("request", { atMost: ${maximum} }), V.retry({ times: ${inner} }), V.retry({ times: config.times }))
    // @ts-expect-error An unknown budget could be smaller than the generated count.
    request.pipe(V.operation("request", { atMost: config.limit }), V.retry({ times: ${inner} }), V.retry({ times: ${outer} }))
    // @ts-expect-error A workflow rule needs the same evidence as a budget.
    workflow.pipe(V.verify({ request: { atMost: config.limit } }))

    // A preselected failed-only branch must not hide first-attempt success.
    declare const choose: boolean
    const read = request.pipe(V.operation("request"))
    const repeated = read.pipe(V.retry({ times: ${inner} }), V.retry({ times: ${outer} }))
    // The two sequences together can reach the last safe integer.
    const full = repeated.pipe(V.andThen(read.pipe(V.retry({ times: ${remaining - 1} }))))
    full.pipe(V.assertAtMost("request", ${Number.MAX_SAFE_INTEGER}))
    // @ts-expect-error A successful last attempt can use the full range.
    full.pipe(V.assertAtMost("request", ${Number.MAX_SAFE_INTEGER - 1}, { on: "success" }))
    // @ts-expect-error Adding one more request overflows the count.
    full.pipe(V.andThen(read))
    // @ts-expect-error A retry beyond the largest safe product must fail closed.
    repeated.pipe(V.retry({ times: ${tooMany} }))
    const offline = Effect.fail("timeout" as const).pipe(V.operation("request"), V.map(() => ""))
    const selected = (choose ? read : offline).pipe(
      V.retry({ times: ${inner} }), V.retry({ times: ${outer} }),
    )
    selected.pipe(V.assertBetween("request", 1, ${maximum}, { on: "success" }))
    ${maximum > 1 ? `
    // @ts-expect-error A successful first request skips every retry.
    selected.pipe(V.assertExactly("request", ${maximum}))
    ` : ""}

    enum Limit { Configured = ${maximum} }
    // @ts-expect-error A numeric enum member can receive a different runtime number.
    workflow.pipe(V.verify({ request: { atMost: Limit.Configured } }))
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

// Two large policies still fit within the safe integer range.
const Retries = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 90_000_000 }))

it.prop(
  "nested retry exhaustion reaches exactly the product of the attempt counts",
  { inner: Retries, outer: Retries },
  ({ inner, outer }) => checkBudget(inner, outer),
  { timeout: 30_000, arbitrary: { runs: 12 } },
)

it("zero retries allow exactly one attempt", () => checkBudget(0, 0))
it("nested retries preserve the count past 64 calls", () => checkBudget(12, 4))
it("nested retries can reach the old 256-call boundary", () => checkBudget(15, 15))
it("nested retries preserve all digits near the safe integer limit", () => checkBudget(89_999_999, 99_999_999))

it("a JSON retry count cannot certify a one-call charge budget", () => {
  checkTypes(`
    import { Effect } from "effect"
    import * as V from "@effect-formver/effect-formver"

    const config = JSON.parse('{"retries":1}')
    declare const payment: Effect.Effect<number, "declined">
    const charge = payment.pipe(V.operation("charge", { atMost: 1 }))
    // @ts-expect-error A decline followed by a retry can charge twice.
    charge.pipe(V.retry({ times: config.retries }), V.verify({ charge: { exactly: 1 } }))
  `)
})
