# effect-formver

Check an Effect v3 workflow's operation budgets with TypeScript 7. Label leaf Effects, compose them, then put a budget assertion at the end of the pipeline. The result is an ordinary runnable Effect.

```sh
bun install --frozen-lockfile
bun run test       # Vitest followed by the compiler checks
bun run typecheck  # compiler checks only
bun run example    # execute the typed checkout locally
```

## Catch a misplaced retry

```ts
import { Effect, pipe } from "effect"
import * as V from "effect-formver"

declare const payment: Effect.Effect<number, "Declined">
declare const receipt: Effect.Effect<string, "Offline">

const charge = payment.pipe(V.operation("charge"))
const save = receipt.pipe(V.operation("save"))
const chargeOnce = V.assertAtMost("charge", 1)

const checkout = pipe(
  charge,
  V.andThen(save.pipe(V.retry({ times: 1 }))),
  chargeOnce,
)

type Bounds = V.Calls<typeof checkout> // { charge: 1; save: 2 }
```

Move the retry outside the sequence and the same assertion fails at compile time.

```ts
const unsafe = charge.pipe(V.andThen(save), V.retry({ times: 1 }))
type UnsafeBounds = V.Calls<typeof unsafe> // { charge: 2; save: 2 }

unsafe.pipe(chargeOnce) // TS2345 includes "charge may run 2 times (budget: 1)"
```

The [runnable example](examples/typed-checkout.ts) fails the first save and succeeds on retry. [Compiler tests](test/budgets.types.ts) exercise the accepted and rejected forms. The package is local and private. Its main entry point uses Effect alone and never reads source text.

## What the compiler checks

- `operation(name)` counts each execution of that leaf once, including failures. Put the label directly on the Effect representing one operation. Reuse the same name for calls sharing a budget.
- `andThen(next)` adds the bounds of both Effects. It keeps the second success type and combines the errors and service requirements.
- `retry({ times: n })` multiplies the whole body's bounds by `n + 1`. A body with error type `never` has no typed failure to retry, so its bound stays unchanged.
- `Calls<typeof workflow>` exposes the bounds in the editor without running anything. They are conservative. For example, an early failure can skip later steps.
- `assertAtMost(name, budget)` requires a tracked workflow with that operation and a bound within budget. It returns the same Effect unchanged. Run `bun run typecheck` in CI. Running Bun alone does no typechecking.

**Scope.** An assertion covers one run of the pipeline up to that point. Put it after all retries. Use single literal names and integer literals from 0 to 64. The expanded workflow can contain up to 64 total leaf executions to bound compiler work. Larger workflows are rejected.

The compiler trusts leaf labels and declared Effect types. A leaf can hide other calls. Type casts, `any`, or dropping the metadata and labelling the result again can bypass a check. Ordinary Effect combinators can erase the metadata, so use the tracked combinators through the assertion. The library makes no claim about payment settlement, exactly-once delivery, concurrency or repeated runs by a caller.

## Optional source analysis

`bun run example:source` runs the independent [text verifier](examples/checkout.ts). It uses Microsoft's TypeScript 6 compatibility scanner alongside the TypeScript 7 compiler. It reads the snippet without executing it and can return a concrete counterexample for its narrower grammar.


The example checks a budget of one call to `charge` in two typechecked inputs.

- [Retry checkout](examples/retry-checkout.ts) returns **Violated**. One possible run is `charge: success → saveReceipt: failure → charge: success → saveReceipt: success`.
- [Retry only the save](examples/retry-save.ts) returns **Proven** with maximum 1. Only the receipt operation can repeat.

A failed attempt counts too. Two invocations alone cannot establish whether two payments settled.

### Source API

```ts
import { Effect, pipe } from "effect"
import { verify } from "effect-formver/source"

const source = `
  import { Effect } from "effect"
  declare const charge: Effect.Effect<void, string>
  export const workflow = Effect.retry(charge, { times: 2 })
`
const verdict = await pipe(
  source,
  verify({ target: "charge", budget: 3 }),
  Effect.runPromise,
)
// { _tag: "Proven", maximum: 3 }
```

`verify({ target, budget })` builds a reusable function from source text to an Effect. The Effect yields a verdict discriminated by `_tag`. **Proven** includes the exact modeled maximum, **Violated** includes a possible execution path over budget, and **Unknown** includes a reason. A budget must be a non-negative safe integer.

### Source grammar and proof

Use the module shape above with one or more distinct declarations before the workflow. Each operation is an opaque, reusable Effect value with the exact type shown. Use ordinary unescaped identifiers that the TypeScript scanner classifies as identifiers. The target must be declared. The workflow expression can be any nesting of

- a declared name,
- `Effect.andThen(left, right)`, which runs the right side only after success, or
- `Effect.retry(body, { times: n })` with a non-negative decimal integer literal. This allows the first attempt plus up to `n` retries on typed failure.

Every operation can independently succeed or fail on each execution. Assume no hidden calls between operations, defects, interruption or concurrency. The verifier recognizes this grammar with the TypeScript scanner. Typecheck the source separately. Other forms such as aliases, callbacks, `pipe`, dynamic schedules and additional statements are outside the grammar. Unsupported input, nesting beyond 128 combinators or paths exceeding 10,000 total calls yield **Unknown**.

One path suffices to bound all modeled paths. For a single operation the maximum is one execution, with either outcome. For a sequence, concatenate both maximal successful paths. Early failure can only skip calls. For a retry, take the maximal body path on every attempt, failing its final operation until the last attempt succeeds. This is feasible because every maximal successful path can switch its last call to failure without changing any counts. That property holds for sequences and for retries after exhausting their allowance, so the argument also covers nested retries.
