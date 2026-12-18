# Rules and combinators

Use literal names for operations. Keys in `V.verify` must match a tracked name, even when the rule says the operation must never run.

## Counts

| Rule inside `V.verify` | Meaning |
| --- | --- |
| `charge: { atMost: 1 }` | Zero or one charge |
| `save: { atLeast: 1 }` | One or more saves |
| `read: { exactly: 3 }` | Three attempts, including typed failures |
| `publish: { never: true }` | Zero calls |
| `fetch: { atLeast: 1, atMost: 3 }` | One to three calls, inclusive |

Use integers from 0 through 64 for workflow rules. Only `atMost` is available on [`V.operation`](./operation), with a minimum budget of 1.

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

Place `V.verify` after all tracked composition. If you reopen `.effect` to build a longer workflow, check the new workflow again.
