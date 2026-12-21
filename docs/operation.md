# Call budgets with V.operation

Use a budget when every tracked workflow that uses a step must respect the same upper limit. Declare it once and reuse the returned function.

## Protect the charge step

<<< ../examples/workflows/compare.ts#setup

<<< ../examples/workflows/compare.ts#operation{1,7}

Each run can charge at most once. The save can run twice because the retry wraps only that step. The result is already an Effect, so pass it directly to `Effect.runPromise`.

## Catch an unsafe composition

Using the same setup, try moving the retry outside the save. TypeScript rejects the retry itself with `charge may run 2 times (budget: 1)`. No final check is necessary.

<<< ../examples/workflows/compare.ts#operation-rejected{7}

## Share a limit

Within one tracked workflow, calls with the same name share the strictest declared limit. A second call labeled `"charge"` counts even if it has no budget of its own. An independent workflow or a separate run starts fresh.

The example below gives the receipt three attempts while keeping the payment outside the retry.

<<< ../examples/workflows/contracts.ts

A budget accepts only `atMost` with a positive [safe integer literal](./reference#counts). Failed attempts count. A string enum member and its underlying string share the same budget. Use [workflow rules](./verify) to forbid an operation, require a minimum count, select an outcome or check ordering.

::: warning Keep the tracked steps
Native `Effect.retry` can drop static tracking. Use `V.retry` and the other [tracked combinators](./reference#tracked-combinators) for a compile-time check. For a native pipeline, label the leaf first and put [`V.enforce()`](./runtime) around the entire retry to guard the budget at runtime.
:::
