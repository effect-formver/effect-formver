# effect-formver

Check how often named operations run and how they relate in an Effect v4 workflow. TypeScript 7+ checks the rules at compile time. No runtime counters or source scanning are required.

Run `bun install --frozen-lockfile` and `bun run docs:dev` to compare `V.verify` and `V.operation` interactively. [Try the same checkout in TypeScript](examples/workflows/compare.ts).

## Start with checkout

Declare the reusable charge limit once. Then check the requirement specific to this checkout. A successful checkout must attempt to save a receipt. A decline may skip that step.

```ts
import { Effect } from "effect"
import * as V from "effect-formver"

declare const payment: Effect.Effect<{ id: string }, "Declined">
declare const saveReceipt: (id: string) => Effect.Effect<void, "Offline">

const charge = V.operation("charge", { atMost: 1 })

const checkout = payment.pipe(
  charge,
  V.flatMap(({ id }) => saveReceipt(id).pipe(
    V.operation("save"),
    V.retry({ times: 1 }),
  )),
  V.verify({ save: { atLeast: 1, on: "success" } }),
)

await Effect.runPromise(checkout.effect)
```

Run the [checkout example](examples/workflows/checkout.ts) with Bun. The tests use Vitest 5 under Node (22.12+, 24 or 26+).

```sh
bun install --frozen-lockfile
bun run example                                  # one charge, two save attempts
bun examples/workflows/checkout.ts --decline     # one charge, zero saves
bun run typecheck                                # check library, tests and examples
bun run test                                     # run Vitest and typecheck
```

Running an example alone skips typechecking. Run `bun run typecheck` or `bun run test` in CI.

## Where to put a rule

| When the rule applies | How to express it |
| --- | --- |
| Every tracked composition using this operation | [Declare a budget](examples/workflows/contracts.ts) with `V.operation("charge", { atMost: 1 })`. |
| A particular workflow or outcome | [Check the workflow](examples/assertions/at-most.ts) with `V.verify({ charge: { atMost: 1 } })`. Plain labels are enough. |
| Both | [Combine them](examples/workflows/checkout.ts). Every requirement must hold. A looser workflow rule cannot override an operation budget. |
| Exploring the current behavior | [Inspect the inferred facts](examples/workflows/inference.ts) with `V.Infer<typeof checkout>`. |

### Operation budgets

A budget takes a literal integer from 1 to 64. Every invocation counts, including a typed failure. All uses of the same label in one workflow share the strictest declared limit. Independent workflows have separate budgets.

```ts
const save = V.operation("save", { atMost: 3 })
const receipt = saveReceipt("pay-42").pipe(save)

// Retrying the save alone is safe.
const safe = payment.pipe(charge, V.andThen(receipt.pipe(V.retry({ times: 2 }))))

// Retrying the whole sequence can run charge twice. TypeScript rejects the retry.
payment.pipe(charge, V.andThen(receipt), V.retry({ times: 1 }))
```

Without a final `V.verify`, the result is runnable directly with `Effect.runPromise(safe)`. Keep using tracked combinators. Native `Effect.retry` can erase the evidence and bypass a budget.

### Workflow rules

Put `V.verify` at the end of the pipeline. Each key names an operation in that workflow. Inline rules offer editor suggestions for the labels. Unknown labels fail, even for `never`, so a typo cannot make a prohibition pass.

```ts
const checked = safe.pipe(V.verify({
  charge: { before: "save" },
  save: { atLeast: 1, atMost: 3, on: "success" },
}))
```

Every field is checked. The optional `on` applies to all fields for that label. Chain another `V.verify` to check a different outcome for the same label. A checked value accepts further checks and blocks accidental retries. Use `yield* checked.effect` or `Effect.runPromise(checked.effect)` to run it. Reopening `.effect` exposes the original workflow, so recheck any subsequent composition.

| Example | Requirement |
| --- | --- |
| [`charge: { atMost: 1 }`](examples/assertions/at-most.ts) | Charge runs at most once. |
| [`save: { atLeast: 1, on: "success" }`](examples/assertions/at-least.ts) | Successful checkout invokes save. |
| [`fetchPage: { atLeast: 1, atMost: 3 }`](examples/assertions/between.ts) | Both bounds are inclusive. |
| [`poll: { exactly: 3, on: "failure" }`](examples/assertions/exactly.ts) | A failed poll exhausts three attempts. |
| [`send: { never: true, on: "failure" }`](examples/assertions/never.ts) | Failed validation skips send. |
| [`charge: { before: "save" }`](examples/assertions/relations.ts) | Every save has an earlier charge. Paths without save pass. |
| [`notify: { implies: "charge" }`](examples/assertions/relations.ts) | If notify runs, charge runs on that path in either order. |
| [`save: { exclusive: "notify" }`](examples/assertions/relations.ts) | No path invokes both. Paths invoking neither pass. |

`on` selects completions of the entire workflow. The default `"all"` includes successes and typed failures. A failed attempt followed by a successful retry counts toward `"success"`. An impossible selection fails verification. Relations count invocations and do not match individual IDs or prove an operation succeeded.

Existing `V.assert*` helpers remain available. For new checks, prefer `V.verify` to group requirements and catch misspelled labels. The older zero-count assertions allow absent labels.

## Inspect inferred behavior

Hover `Facts` in the [inference example](examples/workflows/inference.ts) or inspect one operation at a time.

```ts
type Facts = V.Infer<typeof checkout>
type Charge = Facts["operations"]["charge"]
type Save = V.Infer<typeof checkout, "success">["operations"]["save"]
```

For the opening checkout, `Charge` has `min: 1`, `max: 1` and `before: "save"`. A decline can skip saving. Selecting `"success"` narrows the save count to one or two.

- `success`, `error` and `services` are the original Effect types. `outcomes` lists modeled completions.
- `operations` shows bounds and relationships. A relation of `never` means no matching label was inferred. Relationships involving a label that cannot run on the selected paths are omitted.
- The optional second argument selects `"all"`, `"success"` or `"failure"` for operations. An impossible selection gives `operations: never`. Native pipelines and widened traces without a finite set of steps give `operations: unknown` when tracking evidence is missing.

Inferred facts change with the workflow. Declare a budget or a workflow rule for requirements that should break the build if violated.

## More examples

- [Compensation](examples/workflows/compensation.ts) recovers a failed save with a refund and skips refunds on a decline.
- [Release](examples/workflows/release.ts) releases once after either modeled result of use.
- [Branches](examples/workflows/branches.ts) checks mutually exclusive cache and network paths.
- [Exhausted retries](examples/workflows/exhausted-retries.ts) shows an unreachable success and a skipped publish step.

The compiler checks the examples and [workflow rule tests](test/verify.types.ts). To inspect a rejection, remove the associated `// @ts-expect-error` line and run `bun run typecheck`.

## Documentation site

The VitePress guides import examples from this repository. Run `bun run docs:build` to typecheck them and generate the site, then `bun run docs:preview` to serve the build locally under `/effect-formver/`.

For GitHub Pages, select **GitHub Actions** under **Settings → Pages → Build and deployment → Source**. The [documentation workflow](.github/workflows/docs.yml) checks pull requests and publishes the site on pushes to `main` or a manual run from `main`.

## Property tests

Run the property tests with `bun run vitest run test/*.property.test.ts`. The `@effect/vitest` helpers derive [native Effect generators](https://effect.website/docs/v4/schema/arbitrary) from the input schemas.

- [Checkout execution](test/checkout.property.test.ts) uses `it.effect.prop` to check 100 generated plans against the call order and final result of real Effect workflows. A separate test exhausts all nine saves.
- [Compiler budgets](test/budgets.property.test.ts) uses `it.prop` to check 12 generated pairs of retry limits. Separate tests cover zero retries and the 64-call boundary. Each case runs the local TypeScript compiler on a temporary fixture to check the exact count on failure and reject a budget one call too small using both contracts and explicit assertions.
- [Generated workflow tests](test/composition.property.test.ts) vary success and failure handlers, operation reuse, retries and the selected outcome. For each generated shape they execute every possible sequence of leaf outcomes (up to 64 runs) and check inferred bounds, relationships and explicit assertions against the observed traces.

On failure, copy the entire token after `Replay:` into the failing test's options as a string, e.g. `arbitrary: { replay: '<token>' }`. Rerun the test, then restore `runs` to resume generation.

## What the compiler checks

- `operation(name)` counts each execution of that leaf once, including failures. Put the label directly on the Effect representing one operation. Reuse the same name for calls sharing a budget.
- `andThen(next)` runs the second Effect only if the first succeeds. A typed failure can end the sequence early.
- `flatMap(value => next)` builds a tracked step from the result. Return a conditional expression to choose between tracked branches. Each attempt can choose differently.
- `catch(error => fallback)` recovers a typed failure. The original calls still count. A successful fallback counts as a successful workflow.
- `matchEffect({ onSuccess, onFailure })` selects one tracked handler. Errors from the success handler propagate directly.
- `retry({ times: n })` allows up to `n` additional attempts after typed failures. A final failure exhausts the attempts. A body with error type `never` cannot retry.
- `Calls<typeof workflow>` exposes conservative upper bounds in the editor. When you select between workflows, the type can contain a union of bounds.

## Scope

Verification covers one run up to the check. Place `V.verify` after all tracked retries. Use single literal names and integer literals from 0 to 64 for workflow rules. The expanded workflow can contain up to 64 leaf executions to bound compiler work.

The model conservatively admits all callback branches allowed by their return types. It does not reason about predicates or correlations between data values.

The model considers successful and typed-failure completions. It assumes the declared success and error types describe the possible outcomes and treats `never` as unreachable. It does not prove termination or cover defects, interruption or concurrency.

The compiler trusts leaf labels. A leaf can hide other calls. Type casts, `any`, or dropping the metadata and labelling the result again can bypass a check. Ordinary Effect combinators can erase the metadata, so use the tracked combinators through verification. A count of `charge` invocations says nothing about payment settlement or repeated runs by a caller.
