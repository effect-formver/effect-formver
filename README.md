# effect-formver

Check an Effect v3 workflow's operation budgets with TypeScript 7+. Label leaf Effects, compose them, then put a budget assertion at the end of the pipeline. The result is an ordinary runnable Effect.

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

The [runnable example](examples/typed-checkout.ts) fails the first save and succeeds on retry. [Compiler tests](test/budgets.types.ts) exercise the accepted and rejected forms. The package is local and private. Verification happens entirely in the type system. Effect is the only runtime dependency.

## What the compiler checks

- `operation(name)` counts each execution of that leaf once, including failures. Put the label directly on the Effect representing one operation. Reuse the same name for calls sharing a budget.
- `andThen(next)` adds the bounds of both Effects. It keeps the second success type and combines the errors and service requirements.
- `retry({ times: n })` multiplies the whole body's bounds by `n + 1`. A body with error type `never` has no typed failure to retry, so its bound stays unchanged.
- `Calls<typeof workflow>` exposes the bounds in the editor without running anything. They are conservative. For example, an early failure can skip later steps.
- `assertAtMost(name, budget)` requires a tracked workflow with that operation and a bound within budget. It returns the same Effect unchanged. Run `bun run typecheck` in CI. Running Bun alone does no typechecking.

**Scope.** An assertion covers one run of the pipeline up to that point. Put it after all retries. Use single literal names and integer literals from 0 to 64. The expanded workflow can contain up to 64 total leaf executions to bound compiler work. Larger workflows are rejected.

The compiler trusts leaf labels and declared Effect types. A leaf can hide other calls. Type casts, `any`, or dropping the metadata and labelling the result again can bypass a check. Ordinary Effect combinators can erase the metadata, so use the tracked combinators through the assertion. The library makes no claim about payment settlement, exactly-once delivery, concurrency or repeated runs by a caller.
