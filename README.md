# effect-formver

Check invocation counts, order and relationships between named operations in Effect v4 workflows with TypeScript 7+. TypeScript rejects a misplaced retry or a missing step before the workflow runs.

## Checkout with a payment ID

```ts
import { Effect } from "effect"
import * as V from "effect-formver"

declare const payment: Effect.Effect<{ id: string }, "Declined">
declare const saveReceipt: (id: string) => Effect.Effect<void, "Offline">

const charge = V.operation("charge", { atMost: 1 })
const save = V.operation("save", { atMost: 3 })

const checkout = payment.pipe(
  charge,
  V.flatMap(payment => saveReceipt(payment.id).pipe(
    save,
    V.retry({ times: 1 }),
  )),
)

type Bounds = V.Calls<typeof checkout> // { charge: 1; save: 2 }
await Effect.runPromise(checkout)
```

## Declare a call budget once

With `atMost`, every tracked composition checks the budget automatically. Moving the retry around the entire checkout would allow another charge. TypeScript rejects the change at the retry step.

```ts
checkout.pipe(V.retry({ times: 1 })) // Type error. Charge may run twice.
```

- Use an integer literal from 1 to 64. Each invocation counts, including a typed failure. To forbid a call on a specific outcome, use `assertNever`.
- The limit applies to the label across one composed workflow. All occurrences count, even those labeled without options. If declarations disagree, every limit applies, so the strictest wins. Reusing a name in an independent workflow does not register a global rule.
- `V.andThen`, `V.flatMap`, `V.catch`, `V.matchEffect` and `V.retry` preserve and enforce contracts. Native Effect combinators can erase tracking. For example, `Effect.retry` bypasses this check. There is no runtime counter.
- A plain `V.operation("charge")` still tracks invocations without adding a limit. An explicit assertion can tighten a requirement for a particular workflow.

Run [the contracts example](examples/workflows/contracts.ts) with `bun examples/workflows/contracts.ts`. It charges once and saves on the third attempt.

```ts
const checked = checkout.pipe(
  V.assertBefore("charge", "save"),
  V.assertImplies("charge", "save", { on: "success" }),
)
await Effect.runPromise(checked.effect)
```

**Migration** — Assertions now return a pipeable `Checked` value. Use `yield* checked.effect` or `Effect.runPromise(checked.effect)` to execute it. You can chain further assertions. Both `checked.pipe(Effect.retry(...))` and `checked.pipe(V.retry(...))` fail typechecking. Accessing `.effect` explicitly reopens the workflow. Any composition after that point requires fresh checks.

## Infer rules without writing assertions

Hover `Facts` in the [inference example](examples/workflows/inference.ts). The report works on tracked workflows before or after assertions. It takes no runtime code to produce.

```ts
type Facts = V.Infer<typeof checkout>
type Charge = Facts["operations"]["charge"]
type Save = V.Infer<typeof checkout, "success">["operations"]["save"]
```

For the checkout above, `Charge` has `min: 1`, `max: 1` and `before: "save"`. A decline can skip saving. Selecting `"success"` narrows the save count to one or two and the report shows `implies: "charge"`.

- `success`, `error` and `services` are the original Effect types. `outcomes` lists the modeled completions of the whole workflow, excluding impossible ones.
- `operations` shows bounds for each label. `before`, `implies` and `exclusive` list other labels for which the corresponding rule holds. A relation field of `never` means no such label was inferred. The report omits relationships involving a label that cannot run on the selected paths.
- The optional second argument filters the operations by `"all"` (default), `"success"` or `"failure"`. An impossible selection gives `operations: never`.
- Native Effect pipelines expose their result, error and service types but lose operation names and retry placement. For those pipelines and widened traces without a finite set of steps, `operations` is `unknown`.

Inferred facts change when you edit the workflow. A budget of three allows up to three saves, while the example above can only attempt two. Declare contracts or assertions for requirements that should make a change fail typechecking.

## Run locally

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
- [Compiler budgets](test/budgets.property.test.ts) uses `it.prop` to check 12 generated pairs of retry limits. Separate tests cover zero retries and the 64-call boundary. Each case runs the local TypeScript compiler on a temporary fixture to check the exact count on failure and reject a budget one call too small using both contracts and explicit assertions.
- [Generated workflow tests](test/composition.property.test.ts) vary success and failure handlers, operation reuse, retries and the selected outcome. For each generated shape they execute every possible sequence of leaf outcomes (up to 64 runs) and check inferred bounds, relationships and explicit assertions against the observed traces.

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

## Relations between operations

The [relations example](examples/assertions/relations.ts) compares the three checks. Each accepts the same `on` option as the count assertions. Use two distinct labels present in the workflow.

| Rule | What must hold on each selected completion |
| --- | --- |
| `assertBefore("charge", "save")` | Every save has a prior charge. A path without save passes. |
| `assertImplies("charge", "save")` | If charge runs, save runs at least once in either order. |
| `assertExclusive("save", "notify")` | At most one of the two labels appears. Neither is also allowed. |

These rules concern invocations, including failed attempts. They do not match individual IDs or pair each invocation with a different response. For a single acquisition, combine an order check with exact counts. If an assertion must require a label to run, add `assertAtLeast`.

## Examples by workflow

- [Checkout](examples/workflows/checkout.ts) passes the payment ID to a retried save. Run it with `bun run example`.
- [Compensation](examples/workflows/compensation.ts) uses `V.catch` inside `V.flatMap` so only a failed save triggers a refund.
- [Release](examples/workflows/release.ts) invokes release once after either result of use, via `V.matchEffect`.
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

See the compiler tests for [call budgets](test/budgets.types.ts) and [outcome-specific assertions](test/outcomes.types.ts). Verification happens entirely in the type system. Assertions wrap the original Effect without running it or adding runtime checks. Run `bun run typecheck` in CI because running the example alone skips typechecking.

## What the compiler checks

- `operation(name)` counts each execution of that leaf once, including failures. Put the label directly on the Effect representing one operation. Reuse the same name for calls sharing a budget.
- `andThen(next)` runs the second Effect only if the first succeeds. A typed failure can end the sequence early.
- `flatMap(value => next)` builds a tracked step from the result. Return a conditional expression to choose between tracked branches. Each attempt can choose differently.
- `catch(error => fallback)` recovers a typed failure. The original calls still count. A successful fallback counts as a successful workflow.
- `matchEffect({ onSuccess, onFailure })` selects one tracked handler. Errors from the success handler propagate directly.
- `retry({ times: n })` allows up to `n` additional attempts after typed failures. A final failure exhausts the attempts. A body with error type `never` cannot retry.
- `Calls<typeof workflow>` exposes conservative upper bounds in the editor. When you select between workflows, the type can contain a union of bounds.
- A rule requiring zero invocations, such as `assertNever("refund")`, accepts an absent label. Check its spelling carefully. Other rules reject unknown labels.

## Scope

An assertion covers one run up to that point. Put it after all retries. Use single literal names and integer literals from 0 to 64. The expanded workflow can contain up to 64 leaf executions to bound compiler work.

The model conservatively admits all callback branches allowed by their return types. It does not reason about predicates or correlations between data values.

The model considers successful and typed-failure completions. It assumes the declared success and error types describe the possible outcomes and treats `never` as unreachable. It does not prove termination or cover defects, interruption or concurrency.

The compiler trusts leaf labels. A leaf can hide other calls. Type casts, `any`, or dropping the metadata and labelling the result again can bypass a check. Ordinary Effect combinators can erase the metadata, so use the tracked combinators through the assertion. A count of `charge` invocations says nothing about payment settlement or repeated runs by a caller.
