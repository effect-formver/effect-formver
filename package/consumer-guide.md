# effect-formver

> Consumer documentation for applications using effect-formver with Effect 4. TypeScript 7+ checks modeled paths. Runtime guards observe one execution.

Use the installed package's types as the authority for its version. Import `* as V` from `"@effect-formver/effect-formver"` and `{ Effect }` from `"effect"`. Use strict TypeScript settings and run the application's typecheck. Executing the workflow alone does not check the rules.

### Choose the scope

- For one workflow, label each leaf with `V.operation("name")`. Put `V.verify({ charge: { atMost: 1 } })` after all tracked composition. Run the resulting `checked.effect`.
- For a reusable per-run limit, define `const charge = V.operation("charge", { atMost: 1 })`. Use `payment.pipe(charge)`. Only `atMost` is available here. Without `V.verify` the result is already an Effect.
- Combine them when both apply. All invocations of the same name share the strictest budget in that workflow. A later check cannot loosen it.
- For native pipelines or dynamic limits, label the individual leaf first. Put `V.audit()` or `V.enforce()` around the entire run, including retries.

### Example

```ts
import { Effect } from "effect"
import * as V from "@effect-formver/effect-formver"

declare const payment: Effect.Effect<string, "declined">
declare const receipt: Effect.Effect<void, "offline">

const charge = V.operation("charge", { atMost: 1 })
const save = receipt.pipe(V.operation("save"), V.retry({ times: 1 }))
const checked = payment.pipe(
  charge,
  V.andThen(save),
  V.verify({ save: { atLeast: 1, on: "success" } }),
)

await Effect.runPromise(checked.effect)
```

Supply real Effects for the two declarations. Retrying only the save allows two save attempts and one charge. Retrying the whole sequence can charge twice. A decline skips saving.

## Static checks

- Keep `V.andThen`, `V.flatMap`, `V.catch`, `V.matchEffect` and `V.retry` through the check. Native Effect combinators can erase tracking. If you compose further after unwrapping `.effect`, verify again.
- Use single literal labels. A string enum member shares the underlying string's budget. Unknown names fail even for `never: true`.
- Use `atLeast`, `atMost`, `exactly`, `never: true`, `before`, `implies` or `exclusive`. The optional `on` selects the entire workflow's outcome ("all" by default, "success" or "failure"). Impossible selections fail. A type of `never` marks an unreachable outcome.
- Use positive safe integer literals for budgets. Workflow counts and retry times also allow zero. The maximum is `9_007_199_254_740_991` per label per run, including failed attempts. Arithmetic overflow, numeric enum counts and broad `number` values such as `Number.MAX_SAFE_INTEGER` fail static checks. TypeScript's complexity limits still apply.
- `times` counts extra attempts after typed failures. Two nested retries of 999 allow 1,000,000 calls to a fallible leaf. An infallible body cannot retry. Missing or invalid retry counts throw at construction in JavaScript.
- Inspect `V.Infer<typeof checked>` for bounds and relationships or `V.Calls<typeof checked>` for upper bounds. These are static facts. Inferred operations are `never` for an impossible selection and `unknown` for missing evidence.
- An `any` payload is allowed. Checked boundaries reject erasing the workflow, a callback's whole Effect, policy, count, label or tracking evidence with `any`. Casts and invoking `.pipe` on `any` can bypass the check.

## Compose tracked steps

- Transform values with `V.map` (use `V.map(tracked, genericFn)` for generic inference) and errors with `V.mapError`. Use `V.tap` to run another tracked step and keep the original success value.
- Use `V.ensuring` with an infallible finalizer. Place it before a retry for cleanup per attempt, after a retry for cleanup once. `V.result` captures typed failure as a successful Result. `V.orDie` promotes it to a defect.
- Use `V.decide(predicate)` and successive `V.branch({ onTrue, onFalse })` calls for one shared choice with separate values and histories. Independent callbacks allow independent choices. `V.endDecision` optionally unwraps the final value while retaining history. It rejects non-decisions and double unwrapping. Retrying the entire decision can choose again.
- `V.parallel([a, b])` requires an inline or readonly nonempty fixed tuple. All siblings count and may start in either order. The group waits for all typed results, returning values or the first typed error in input order. The success continuation follows all siblings. Defects and interruption follow Effect cancellation.

## Runtime checks

- Label before native operations such as `Effect.retry` erase static evidence. `V.audit(rules?, options?)` returns `{ exit, outcome, counts, violations }`. Both runtime APIs accept dynamic limits. Absent labels count as zero, so check spelling.
- `V.enforce` can block unconditional upper bounds, `never`, `before` and `exclusive` violations before a call. The blocked attempt stays out of counts. The guard uses encountered budgets. Pass an explicit rule for protection from the first call. Lower bounds, `implies` and outcome-specific rules are checked at completion. Handle `V.VerificationError` via `.report`. Defects and interruption propagate.
- Runtime outcomes also include `defect`, `interrupted`, `timeout` and `blocked`. Use `{ timeout, onReport }` as the second argument. Timeouts cooperate with interruption and wait for cleanup. Cleanup defects remain visible. External cancellation propagates and still triggers `onReport`.
- Supply one service with `V.provideService`. For full replacement use `V.setContext`, which preserves observers and existing static tracking. It cannot restore lost evidence. If an open scope overrides the supervisor or tracer, native `Effect.setContext` in a child can discard the remaining observer. Alternatively install the guard inside the replacement before forking.
- Only labeled calls during the observed execution count. A report cannot establish termination, settlement, behavior on other paths or idempotency across runs.

## Documentation

- [Workflow rules](https://effect-formver.github.io/effect-formver/verify.html)
- [Reusable operation budgets](https://effect-formver.github.io/effect-formver/operation.html)
- [Both checks in one checkout](https://effect-formver.github.io/effect-formver/checkout.html)
- [Transformations and cleanup](https://effect-formver.github.io/effect-formver/composition.html)
- [Decisions and parallel work](https://effect-formver.github.io/effect-formver/control-flow.html)
- [Auditing and enforcement](https://effect-formver.github.io/effect-formver/runtime.html)
- [Rules and tracked combinators](https://effect-formver.github.io/effect-formver/reference.html)
- [Inferred types and limits](https://effect-formver.github.io/effect-formver/inference.html)
- [Runnable checkout source](https://raw.githubusercontent.com/effect-formver/effect-formver/main/examples/workflows/checkout.ts)
