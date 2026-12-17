import { expect, it } from "@effect/vitest"
import { Effect } from "effect"
import { verify } from "../src/verify"

const source = (expression: string) => `
  import { Effect } from "effect"
  declare const charge: Effect.Effect<void, string>
  declare const saveReceipt: Effect.Effect<void, string>
  export const workflow = ${expression}
`

it.effect("counts one invocation of a declared operation", () =>
  Effect.gen(function* () {
    const result = yield* verify({ source: source("charge"), target: "charge", budget: 1 })
    expect(result).toEqual({ _tag: "Proven", maximum: 1 })
  }),
)

it.effect("does not count a declared operation the workflow never uses", () =>
  Effect.gen(function* () {
    const result = yield* verify({ source: source("charge"), target: "saveReceipt", budget: 0 })
    expect(result).toEqual({ _tag: "Proven", maximum: 0 })
  }),
)

it.effect("refuses to prove a budget for an undeclared target", () =>
  Effect.gen(function* () {
    const result = yield* verify({ source: source("charge"), target: "chagre", budget: 1 })
    expect(result).toEqual({ _tag: "Unknown", reason: expect.stringContaining("chagre") })
  }),
)

it.effect("reports both calls when a sequence exceeds its budget", () =>
  Effect.gen(function* () {
    const result = yield* verify({
      source: source("Effect.andThen(charge, charge)"),
      target: "charge",
      budget: 1,
    })
    expect(result).toEqual({
      _tag: "Violated",
      path: ["charge: success", "charge: success"],
    })
  }),
)

it.effect("can charge twice after a receipt failure retries the whole checkout", () =>
  Effect.gen(function* () {
    const result = yield* verify({
      source: source("Effect.retry(Effect.andThen(charge, saveReceipt), { times: 1 })"),
      target: "charge",
      budget: 1,
    })
    expect(result).toEqual({
      _tag: "Violated",
      path: ["charge: success", "saveReceipt: failure", "charge: success", "saveReceipt: success"],
    })
  }),
)

it.effect("proves a single charge when only saving the receipt retries", () =>
  Effect.gen(function* () {
    const result = yield* verify({
      source: source("Effect.andThen(charge, Effect.retry(saveReceipt, { times: 1 }))"),
      target: "charge",
      budget: 1,
    })
    expect(result).toEqual({ _tag: "Proven", maximum: 1 })
  }),
)

it.effect("rejects fractional call budgets", () =>
  Effect.gen(function* () {
    const result = yield* verify({ source: source("charge"), target: "charge", budget: 1.5 })
    expect(result).toEqual({ _tag: "Unknown", reason: expect.stringContaining("budget") })
  }),
)

it.effect("bounds the entire witness across a sequence", () =>
  Effect.gen(function* () {
    const result = yield* verify({
      source: source("Effect.andThen(Effect.retry(charge, { times: 9999 }), saveReceipt)"),
      target: "charge",
      budget: 1,
    })
    expect(result._tag).toBe("Unknown")
  }),
)

it.effect("returns Unknown for deeply nested input instead of overflowing the stack", () =>
  Effect.gen(function* () {
    const result = yield* verify({
      source: source("Effect.retry(".repeat(5000) + "charge" + ", { times: 0 })".repeat(5000)),
      target: "charge",
      budget: 1,
    })
    expect(result._tag).toBe("Unknown")
  }),
)

it.effect("rejects ambiguous declarations with an escaped duplicate name", () =>
  Effect.gen(function* () {
    const ambiguous = source("charge").replace("saveReceipt", String.raw`ch\u0061rge`)
    const result = yield* verify({ source: ambiguous, target: "charge", budget: 1 })
    expect(result._tag).toBe("Unknown")
  }),
)

it.effect("identifies a dynamic retry count without evaluating it", () =>
  Effect.gen(function* () {
    const result = yield* verify({
      source: source("Effect.retry(charge, { times: getLimit() })"),
      target: "charge",
      budget: 1,
    })
    expect(result).toEqual({ _tag: "Unknown", reason: expect.stringContaining("getLimit") })
  }),
)

it.effect("rejects a standalone declare expression before a const", () =>
  Effect.gen(function* () {
    const split = source("charge").replace("declare const", "declare\nconst")
    const result = yield* verify({ source: split, target: "charge", budget: 1 })
    expect(result._tag).toBe("Unknown")
  }),
)
