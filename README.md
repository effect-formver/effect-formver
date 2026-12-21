# effect-formver

Check how often named operations run and how they relate in an Effect v4 workflow. Use TypeScript 7+ to verify all modeled paths, or observe one execution with Effect.

- `V.verify` checks a tracked workflow at compile time. A failing rule breaks the build.
- `V.audit` runs an Effect and reports what actually happened, including defects and interruption.
- `V.enforce` can block a call before it starts and checks the remaining rules when the run finishes.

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
| A native pipeline or a runtime limit | [Observe a run or guard a side effect](examples/workflows/audit.ts) with `V.audit` or `V.enforce`. |

### Operation budgets

Every invocation counts, including one that fails. All uses of the same label in a tracked workflow share the strictest declared limit. Independent runs have separate budgets. A string enum member and its underlying string share one operation name.

Use a positive safe integer literal for a budget. Retry counts and workflow rules also allow zero. The compiler rejects numeric enum members because TypeScript can assign an arbitrary `number` variable to them. At runtime, `V.retry` also rejects missing and invalid counts so untyped configuration cannot accidentally enable unlimited retries.

```ts
const save = V.operation("save", { atMost: 3 })
const receipt = saveReceipt("pay-42").pipe(save)

// Retrying the save alone is safe.
const safe = payment.pipe(charge, V.andThen(receipt.pipe(V.retry({ times: 2 }))))

// Retrying the whole sequence can run charge twice. TypeScript rejects the retry.
payment.pipe(charge, V.andThen(receipt), V.retry({ times: 1 }))
```

Without a final `V.verify`, the result is runnable directly with `Effect.runPromise(safe)`. Keep using tracked combinators for a static proof. A native `Effect.retry` can drop the evidence. Put [`V.enforce()`](#observe-or-guard-a-real-execution) around the entire native run to guard a budget.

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

Existing `V.assert*` helpers remain available. For new checks, prefer `V.verify` to group requirements and catch misspelled labels. The older zero-count assertions allow absent labels. If their options can be `undefined`, the check must pass both with the selected outcome and with the default `"all"`.

### Transform a value and release a resource

Use `V.map` for a pure transformation and `V.tap` for a tracked side effect that keeps the original value. Use `V.ensuring` for cleanup with no typed failure. If the audit fails, the cleanup runs and the caller still receives the audit error.

```ts
declare const read: Effect.Effect<{ id: number }, "Offline">
declare const audit: (id: number) => Effect.Effect<void, "LogFailed">
declare const release: Effect.Effect<void>

const job = read.pipe(
  V.operation("read"),
  V.map(row => row.id),
  V.tap(id => audit(id).pipe(V.operation("audit"))),
  V.ensuring(release.pipe(V.operation("release"))),
  V.verify({
    release: { exactly: 1 },
    audit: { exactly: 1, before: "release", on: "success" },
  }),
)
```

On success, `job.effect` returns the numeric ID. Place `V.ensuring` after `V.retry` to release once per run, or before it to release after each attempt. For resources acquired during a workflow, [attach cleanup inside the successful acquisition callback](examples/workflows/release.ts).

For a generic transformation like `const wrap = <T>(value: T) => ({ value })`, use `V.map(tracked, wrap)` so TypeScript sees the input when inferring the result. A standalone `V.map(wrap)` can infer `unknown` before it sees the workflow. A generic identity function also works as `V.map(identity)(tracked)`.

### Keep one decision across several steps

Two independent callbacks can each choose either source, even if their implementations read the same flag. [Make the shared decision explicit](examples/workflows/shared-decision.ts) to prove that both pages use the same source.

```ts
const page = (n: number) => V.branch({
  onTrue: () => cache(n),
  onFalse: () => network(n),
})

const pages = mode.pipe(
  V.decide(offline => offline),
  page(1),
  page(2),
  V.endDecision,
  V.verify({ cache: { exclusive: "network" } }),
)
```

`V.decide` evaluates the predicate once when `mode` succeeds. Each `V.branch` receives the previous value on its side of the decision. The two handlers can return different types. `V.endDecision` returns the last selected value. Keep the branches together, since a general transformation like `V.map` can change the decision.

For one choice, `V.flatMap` alone is enough. Put the retry **inside** the callback to keep the selected source for every attempt.

```ts
const page = mode.pipe(
  V.flatMap(offline => (offline ? cache(1) : network(1)).pipe(V.retry({ times: 1 }))),
)
```

A choice made before labeling, such as `(offline ? local : remote).pipe(V.operation("read"), V.retry({ times: 1 }))`, also stays fixed. The two Effects can return different types. Keep each choice tracked if either side already has a label. Combining a tracked Effect with an ordinary Effect can erase the tracking information in TypeScript.

Putting `V.retry` around the whole decision or after `V.flatMap` retries `mode` too. The [retry test](test/workflows.test.ts) shows how a cache miss can then lead to a network request on the same run.

### Run independent operations in parallel

[`V.parallel([profile, unread])`](examples/workflows/parallel.ts) starts a fixed, nonempty tuple of tracked Effects concurrently. Supply the tuple inline or declare it with `as const`. Mutable tuples are rejected because `push` can change their length without updating their TypeScript type. The group takes a snapshot at construction.

The group waits for every typed result and returns the values in input order. If several children fail, the first typed error in input order wins. Defects and interruption follow Effect's cancellation behavior.

Budgets include every sibling. The compiler allows either sibling to start first, while both precede a continuation that runs after they succeed. Use `V.audit` around native concurrency when you want to check the order observed in one run.

## Observe or guard a real execution

Label each leaf before building a native pipeline. A [native retry](examples/workflows/audit.ts) can run the same leaf twice even after TypeScript loses the labels.

```ts
const charge = Effect.fail("declined").pipe(V.operation("charge", { atMost: 1 }))
const native = charge.pipe(Effect.retry({ times: 1 }))

// These are two separate executions of the simulated payment.
const report = await Effect.runPromise(native.pipe(V.audit()))
// report.outcome === "failure", report.counts.charge === 2

const protectedPayment = native.pipe(V.enforce())
// The second invocation is blocked. Handle the error with Effect.catchTag.
const exit = await Effect.runPromiseExit(protectedPayment)
```

Both steps take a rule map and an optional `{ timeout, onReport }`. Each execution gets fresh counts shared by its child fibers. A report includes the workflow's `exit`, `outcome`, `counts` and `violations`. A missing label has zero calls and no entry in `counts`. Runtime rules can use dynamic limits and mention labels that never run, so check label spelling. Use a plain object with enumerable string keys, including a computed key for `["__proto__"]`.

- `V.audit` returns the report. `V.enforce` preserves a valid result or raises a typed `VerificationError` with a `report`. Original defects and interruption propagate through enforcement.
- Unconditional upper bounds, `never`, `before` and `exclusive` can block a call before the leaf runs. A blocked attempt appears in the violation's proposed count and stays out of `counts`. The guard uses the strictest label budget it has encountered. Pass an explicit rule to enforce a limit from the start.
- Lower bounds, `implies` and outcome-specific rules are checked at completion. They cannot undo earlier effects. Runtime `on` also accepts `"defect"`, `"interrupted"`, `"timeout"` and `"blocked"`.
- A [timeout](examples/workflows/timeout.ts) requests interruption and waits for cleanup. A cleanup defect takes precedence over the timeout. Interruption cannot force a synchronous infinite loop or uninterruptible work to stop. An external cancellation still interrupts the caller. Use `onReport` to receive the final report in that case.

### Replacing the Effect context

Use `Effect.provideContext` to add services. Use `V.setContext` for a complete replacement inside a guard. It keeps the active observers and preserves the static evidence of a tracked input.

```ts
import { Context } from "effect"

const charge = payment.pipe(V.operation("charge"), V.setContext(Context.empty()))
const guarded = Effect.all([charge, charge], { concurrency: "unbounded" }).pipe(
  V.enforce({ charge: { atMost: 1 } }),
)
```

The observer combines with Effect's supervisor and forwards the caller's tracing hooks. Scope finalizers use the guard active at close. An explicit override of those runtime services inside an open scope can stop children from inheriting the observer on their fiber. If a child then uses native `Effect.setContext` to discard the remaining services, a label inside it can escape the guard. `V.setContext` carries the observer through that replacement. You can also put the guard inside the replacement, before forking.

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

Keep the inferred workflow type when passing it through a helper. A manual `Tracked` annotation can erase the order and counts. A finite tuple of literal labels still gives conservative upper bounds. If only the trace is widened, the verifier can still recover names from intact counts. If the counts are lost too, a name such as `string` can overlap any label and the bounds become unknown.

Inferred facts change with the workflow. Declare a budget or a workflow rule for requirements that should break the build if violated.

## More examples

- [Compensation](examples/workflows/compensation.ts) recovers a failed save with a refund and skips refunds on a decline.
- [Release](examples/workflows/release.ts) releases once after either modeled result of use.
- [Branches](examples/workflows/branches.ts) checks mutually exclusive cache and network paths.
- [Exhausted retries](examples/workflows/exhausted-retries.ts) shows an unreachable success and a skipped publish step.

The compiler checks the examples and [workflow rule tests](test/verify.types.ts). The [declaration test](test/declarations.test.ts) also imports exported steps into a second TypeScript project and checks that their budgets still apply. To inspect a rejection, remove the associated `// @ts-expect-error` line and run `bun run typecheck`.

## Documentation site

The VitePress guides import examples from this repository. Run `bun run docs:build` to typecheck them and generate the site, then `bun run docs:preview` to serve the build locally under `/effect-formver/`.

For GitHub Pages, select **GitHub Actions** under **Settings → Pages → Build and deployment → Source**. The [documentation workflow](.github/workflows/docs.yml) checks pull requests and publishes the site on pushes to `main` or a manual run from `main`.

## Property tests

Run the property tests with `bun run vitest run test/*.property.test.ts`. The `@effect/vitest` helpers derive [native Effect generators](https://effect.website/docs/v4/schema/arbitrary) from the input schemas.

- [Checkout execution](test/checkout.property.test.ts) uses `it.effect.prop` to check 100 generated plans against the call order and final result of real Effect workflows. A separate test exhausts all nine saves.
- [Transformations and cleanup](test/transformations.property.test.ts) checks 50 generated read and audit plans with cleanup inside and outside the retry.
- [Compiler budgets](test/budgets.property.test.ts) checks nested retries against independently calculated counts. Each generated fixture must compile at the exact limit and reject both a budget one call too small and arithmetic that exceeds the safe range.
- [Generated workflow tests](test/composition.property.test.ts) vary handlers, operation reuse, retries and cleanup placement. Each shape runs every possible sequence of leaf outcomes (up to 4,096 runs). The tests compare bounds for all four operations and relationships for every ordered pair against the observed traces for success, failure and all completions.
- [Shared decisions](test/decision.property.test.ts) and [parallel retries](test/parallel.property.test.ts) check branch choice, typed failures and invocation counts on generated plans.
- [Runtime checks](test/audit.property.test.ts) compare reports and the point where enforcement blocks a call with an independent trace of a native Effect generator. They also vary the context captured by a finalizer and how it starts child fibers.

On failure, copy the entire token after `Replay:` into the failing test's options as a string, e.g. `arbitrary: { replay: '<token>' }`. Rerun the test, then restore `runs` to resume generation.

## What the compiler checks

- `operation(name)` counts each execution of that leaf once, including failures. Put the label directly on the Effect representing one operation. Reuse the same name for calls sharing a budget.
- `map(value => result)` transforms a successful value without adding an operation.
- `mapError` transforms a typed failure. `result` captures a success or typed failure in a successful `Result`. `orDie` turns a typed failure into a defect.
- `provideService(key, implementation)` supplies one service while preserving the tracked operations.
- `setContext(context)` replaces the services of a tracked or native Effect. The supplied context must satisfy all service requirements.
- `tap(value => next)` runs a tracked Effect on success. It retains the original value if the tap succeeds and propagates its typed failure otherwise.
- `ensuring(finalizer)` runs tracked cleanup after success or typed failure and preserves the original result. The finalizer must have error type `never`.
- `andThen(next)` runs the second Effect only if the first succeeds. A typed failure can end the sequence early.
- `flatMap(value => next)` builds a tracked step from the result. Return a conditional expression to choose between tracked branches. Each attempt can choose differently.
- `catch(error => fallback)` recovers a typed failure. The original calls still count. A successful fallback counts as a successful workflow.
- `matchEffect({ onSuccess, onFailure })` selects one tracked handler. Errors from the success handler propagate directly.
- `decide`, `branch` and `endDecision` carry one choice across several tracked handlers.
- `parallel` combines the counts of all siblings and considers both possible start orders for each pair of labels.
- `retry({ times: n })` allows up to `n` additional attempts after typed failures. A final failure exhausts the attempts. A body with error type `never` cannot retry.
- `Calls<typeof workflow>` exposes conservative upper bounds in the editor. When you select between workflows, the type can contain a union of bounds.

## Scope

Verification covers one run up to the check. Place `V.verify` after all tracked retries. Repeating a checked workflow starts another run.

**Counts.** Two nested retries of 999 can invoke a fallible operation a million times. The compiler accepts up to `9_007_199_254_740_991` invocations per label. This is the value of `Number.MAX_SAFE_INTEGER`. Use a literal in a static rule because TypeScript gives the constant itself the broad type `number`. The [type arithmetic](src/internal/arithmetic.ts) works one decimal digit at a time and rejects overflow. Unreachable steps consume no calls. Very complex types can still reach TypeScript's own compiler limits.

**Paths.** Static proofs cover success and typed failure. The model treats `never` as unreachable and considers every branch allowed by a callback's return type. Use [a shared decision](#keep-one-decision-across-several-steps) to express a correlation. Observing one execution can reveal defects, cancellation and timing behavior, but cannot prove termination or rule out problems on other runs.

**Evidence.** A tracked Effect can produce an `any` payload and retain its counts. A callback returning the entire workflow as `any` loses those counts and fails verification. Retry policies, budgets and static rules also require typed inputs. Validate external data and narrow it to a literal before using it in a static proof. A type assertion, a misleading annotation or calling `.pipe` on `any` can bypass the compiler.

**Observation.** `V.operation` wraps its leaf and checks the current fiber for observers when it runs. This changes the Effect's object identity. Only `audit` and `enforce` allocate counters. They see labeled invocations in the active Effect context. Unlabeled work, a separate runtime and detached work after the report are outside that scope. A charge attempt alone cannot establish whether a payment settled.
