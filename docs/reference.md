# Rules and combinators

Use literal names for operations. Keys in `V.verify` must match a tracked name, even when the rule says the operation must never run.

Inline rules offer editor suggestions for tracked labels. For new checks, prefer `V.verify` over the older `V.assert*` helpers. The older zero-count assertions can pass for a misspelled label.

## Counts

| Rule inside `V.verify` | Meaning |
| --- | --- |
| `charge: { atMost: 1 }` | Zero or one charge |
| `save: { atLeast: 1 }` | One or more saves |
| `read: { exactly: 3 }` | Three attempts, including typed failures |
| `publish: { never: true }` | Zero calls |
| `fetch: { atLeast: 1, atMost: 3 }` | One to three calls, inclusive |

The maximum is **9,007,199,254,740,991 invocations per label per run**, including typed failures. Each label has its own count. There is no fixed workflow-wide limit on the number of steps.

- [Operation budgets](./operation) require a positive safe integer literal. Only `atMost` is available.
- Workflow counts and `V.retry({ times })` accept non-negative safe integer literals, including zero. Missing or invalid retry counts from JavaScript throw when constructing the step.
- Write `9_007_199_254_740_991` for the maximum in a static check. TypeScript types `Number.MAX_SAFE_INTEGER` as `number`. Numeric enum members are also rejected because they can hide a different runtime value. [Runtime rules](./runtime) accept dynamic limits.

### Count nested retries

Each retry adds attempts after a typed failure. A fallible leaf with two nested retries of 999 can run 1,000 × 1,000 times.

```ts
import { Effect } from "effect"
import * as V from "@effect-formver/effect-formver"

declare const request: Effect.Effect<string, "offline">
const batch = request.pipe(
  V.operation("read"),
  V.retry({ times: 999 }),
  V.retry({ times: 999 }),
)
type Maximum = V.Calls<typeof batch>["read"] // 1_000_000
batch.pipe(V.verify({ read: { exactly: 1_000_000, on: "failure" } }))
```

An infallible body cannot consume a retry. Unreachable steps contribute zero. The compiler rejects sums or products outside the safe range. Very complex workflows can still reach TypeScript's own complexity limits.

## Outcomes

Add `on: "success"` or `on: "failure"` to select the final result. The default `"all"` includes both. The selection applies to every field in that label's rule. Chain another `V.verify` to give the same label a different requirement on another outcome.

Here the read always fails. Two retries give three attempts, and the publish step is unreachable.

<<< ../examples/workflows/exhausted-retries.ts

## Relationships

| Rule | Requirement on each selected path |
| --- | --- |
| `charge: { before: "save" }` | Each save has an earlier charge. A path without saves passes. |
| `notify: { implies: "charge" }` | If notify runs, charge also runs, in either order. |
| `save: { exclusive: "notify" }` | At most one of these names occurs. Neither is also allowed. |

These rules relate invocations. They do not match payment IDs or prove that a charge succeeded.

<<< ../examples/assertions/relations.ts

## Tracked combinators

| Step | What the compiler tracks |
| --- | --- |
| `V.operation(name)` | One call per execution of the labeled Effect, even on typed failure. |
| `V.andThen(next)` | Run the next step after success. |
| `V.flatMap(value => next)` | Choose the next tracked step using the success value. |
| `V.catch(error => fallback)` | Recover a typed failure. Earlier calls still count. |
| `V.matchEffect({ onSuccess, onFailure })` | Choose one handler. Errors from the success handler propagate. |
| `V.retry({ times: n })` | Up to `n` additional attempts on typed failure. An Effect with error type `never` cannot retry. |
| `V.map(f)`, `V.mapError(f)` | Transform the success value or typed error without adding a call. Use `V.map(tracked, f)` for generic inference. |
| `V.tap(f)` | Run a tracked side effect on success. Keep the original value if it succeeds. |
| `V.ensuring(finalizer)` | Run tracked cleanup after success or typed failure. The finalizer's error type must be `never`. |
| `V.result`, `V.orDie` | Capture typed failure as a successful `Result`, or turn it into a defect. |
| `V.provideService(key, value)` | Supply one service without losing call history. |
| `V.setContext(context)` | Replace all services while retaining active observers and any existing tracking. |
| `V.decide(predicate)`, `V.branch(handlers)`, `V.endDecision` | Make one choice, reuse it across handlers and optionally unwrap the selected value. |
| `V.parallel([a, b])` | Count both siblings in either start order. Continue on success after both complete. |

Place `V.verify` after all tracked composition. A checked value accepts another check but blocks a direct retry. Use `yield* checked.effect` inside an Effect generator or `Effect.runPromise(checked.effect)` to run it. If you reopen `.effect` to build a longer workflow, check the new workflow again.

See [transformations and cleanup](./composition) and [decisions and parallel work](./control-flow) for examples. For observations of one execution, see [runtime rules](./runtime).
