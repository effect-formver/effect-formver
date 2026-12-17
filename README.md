# effect-formver

Check how many times a named operation can run during **one invocation** of a small Effect v3 workflow. The verifier reads TypeScript as text. It never imports or runs the input.

```sh
bun install --frozen-lockfile
bun run example
bun run test
bun run typecheck
```

## Checkout

The example checks a budget of one call to `charge` in two typechecked inputs.

- [Retry checkout](examples/retry-checkout.ts) returns **Violated**. One possible run is `charge: success → saveReceipt: failure → charge: success → saveReceipt: success`.
- [Retry only the save](examples/retry-save.ts) returns **Proven** with maximum 1. Only the receipt operation can repeat.

A failed attempt counts too. Two invocations alone cannot establish whether two payments settled.

## API

```ts
import { Effect, pipe } from "effect"
import { verify } from "./src/verify"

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

## Scope and proof

Use the module shape above with one or more distinct declarations before the workflow. Each operation is an opaque, reusable Effect value with the exact type shown. Use ordinary unescaped identifiers that the TypeScript scanner classifies as identifiers. The target must be declared. The workflow expression can be any nesting of

- a declared name,
- `Effect.andThen(left, right)`, which runs the right side only after success, or
- `Effect.retry(body, { times: n })` with a non-negative decimal integer literal. This allows the first attempt plus up to `n` retries on typed failure.

Every operation can independently succeed or fail on each execution. Assume no hidden calls between operations, defects, interruption or concurrency. The verifier recognizes this grammar with the TypeScript scanner. Typecheck the source separately. Other forms such as aliases, callbacks, `pipe`, dynamic schedules and additional statements are outside the grammar. Unsupported input, nesting beyond 128 combinators or paths exceeding 10,000 total calls yield **Unknown**.

One path suffices to bound all modeled paths. For a single operation the maximum is one execution, with either outcome. For a sequence, concatenate both maximal successful paths. Early failure can only skip calls. For a retry, take the maximal body path on every attempt, failing its final operation until the last attempt succeeds. This is feasible because every maximal successful path can switch its last call to failure without changing any counts. That property holds for sequences and for retries after exhausting their allowance, so the argument also covers nested retries.
