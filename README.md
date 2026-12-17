# effect-formver

Check how often an operation runs in an Effect v4 workflow with TypeScript 7+. Label leaf Effects, compose them, then check the counts at the end of the pipeline. The result is an ordinary runnable Effect.

Use Bun for package management and scripts. The test suite uses Vitest 5 under Node (22.12+, 24 or 26+).

```sh
bun install --frozen-lockfile
bun run test       # unit and property tests, then the compiler checks
bun run typecheck  # compiler checks only
bun run example    # execute the typed checkout locally
```

## Property tests

Run the property tests with `bun run vitest run test/*.property.test.ts`. The `@effect/vitest` helpers derive [native Effect generators](https://effect.website/docs/v4/schema/arbitrary) from the input schemas.

- [Checkout execution](test/checkout.property.test.ts) uses `it.effect.prop` to check 100 generated plans against the call order and final result of real Effect workflows. A separate test exhausts all nine saves.
- [Compiler budgets](test/budgets.property.test.ts) uses `it.prop` to check 12 generated pairs of retry limits. Separate tests cover zero retries and the 64-call boundary. Each case runs the local TypeScript compiler on a temporary fixture to check the exact count on failure and reject a budget one call too small.

On failure, copy the entire token after `Replay:` into the failing test's options as a string, e.g. `arbitrary: { replay: '<token>' }`. Rerun the test, then restore `runs` to resume generation.

## Choose which completions to check

Start with [assertAtLeast](examples/assertions/at-least.ts). Run it with `bun examples/assertions/at-least.ts`. It shows what happens when a charge can be declined and the save that follows it is infallible.

| Option | Which checkout runs count? | Does every such run invoke save at least once? |
| --- | --- | --- |
| `{ on: "all" }` or omitted | Both approval and decline | No, a decline skips save |
| `{ on: "success" }` | Approval | Yes |
| `{ on: "failure" }` | Decline | No |

The outcome belongs to the **whole workflow at the assertion**. A failed attempt followed by a successful retry counts toward the success case. Each invocation counts even when it fails. If there is no modeled completion for the selected outcome, the compiler rejects the assertion.

## Examples by assertion

Every assertion takes an optional final `{ on: "all" | "success" | "failure" }` argument. The compiler checks each example during `bun run typecheck`. To see a rejected claim's diagnostic, remove the preceding `// @ts-expect-error` line and run that command again.

| Lesson | What the example checks |
| --- | --- |
| [assertAtLeast](examples/assertions/at-least.ts) | Compare all three outcomes on the same checkout |
| [assertAtMost](examples/assertions/at-most.ts) | Limit charges by moving a retry inside the save step |
| [assertExactly](examples/assertions/exactly.ts) | Require three polls only when all attempts fail |
| [assertNever](examples/assertions/never.ts) | Prevent sending on failed validation |
| [assertBetween](examples/assertions/between.ts) | Allow one to three fetch attempts, inclusive |

## Examples by workflow

- [Checkout](examples/workflows/checkout.ts) combines three assertions on a single pipeline. Run it with `bun run example`.
- [Branches](examples/workflows/branches.ts) checks both cached and network results.
- [Exhausted retries](examples/workflows/exhausted-retries.ts) shows an unreachable success and a skipped publish step.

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

See the compiler tests for [call budgets](test/budgets.types.ts) and [outcome-specific assertions](test/outcomes.types.ts). Verification happens entirely in the type system. At runtime, each assertion returns the same Effect unchanged. Run `bun run typecheck` in CI because running the example alone skips typechecking.

## What the compiler checks

- `operation(name)` counts each execution of that leaf once, including failures. Put the label directly on the Effect representing one operation. Reuse the same name for calls sharing a budget.
- `andThen(next)` runs the second Effect only if the first succeeds. A typed failure can end the sequence early.
- `retry({ times: n })` allows up to `n` additional attempts after typed failures. A final failure exhausts the attempts. A body with error type `never` cannot retry.
- `Calls<typeof workflow>` exposes conservative upper bounds in the editor. When you select between workflows, the type can contain a union of bounds.
- A rule requiring zero invocations, such as `assertNever("refund")`, accepts an absent label. Check its spelling carefully. Other rules reject unknown labels.

## Scope

An assertion covers one run up to that point. Put it after all retries. Use single literal names and integer literals from 0 to 64. The expanded workflow can contain up to 64 leaf executions to bound compiler work.

The model considers successful and typed-failure completions. It assumes the declared success and error types describe the possible outcomes and treats `never` as unreachable. It does not prove termination or cover defects, interruption or concurrency.

The compiler trusts leaf labels. A leaf can hide other calls. Type casts, `any`, or dropping the metadata and labelling the result again can bypass a check. Ordinary Effect combinators can erase the metadata, so use the tracked combinators through the assertion. A count of `charge` invocations says nothing about payment settlement or repeated runs by a caller.
