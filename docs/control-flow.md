# Decisions and parallel work

A shared decision constrains which steps can run together. A parallel group allows several steps to start in any order. Express that difference in the workflow so TypeScript can check the right relationships.

## Choose a source once

Two pages must both come from the cache or both from the network. Two independent `V.flatMap` callbacks can read the same flag, but their return types still permit different choices. The first check below fails for that reason.

<<< ../examples/workflows/shared-decision.ts

1. `V.decide(predicate)` evaluates the predicate once when the preceding step succeeds.
2. Each `V.branch({ onTrue, onFalse })` reuses the choice. Its handler receives the previous value for that side. The branches can return different types and retain separate call histories.
3. `V.endDecision` unwraps `{ selected, value }` to the final value and keeps the history. You can verify before unwrapping if you want to keep the selection. TypeScript rejects unwrapping a non-decision or ending the same decision twice.

Keep related branches together. A general transformation such as `V.map` can change the decision value.

## Choose what a retry can repeat

The reads above always succeed. If a read can fail, put the retry inside `V.flatMap` to retry the selected source without checking the mode again.

```ts
import { Effect } from "effect"
import * as V from "@effect-formver/effect-formver"

declare const offlineMode: Effect.Effect<boolean>
declare const readCache: Effect.Effect<string, "CacheMiss">
declare const download: Effect.Effect<string, "Offline">

const mode = offlineMode.pipe(V.operation("mode", { atMost: 1 }))
const cache = readCache.pipe(V.operation("cache"))
const network = download.pipe(V.operation("network"))

const page = mode.pipe(
  V.flatMap(offline =>
    (offline ? cache : network).pipe(V.retry({ times: 1 }))
  ),
  V.verify({ cache: { exclusive: "network" } }),
)
```

The mode is read once. The selected source can run twice. Keep both alternatives tracked, since mixing a tracked and a native Effect can erase the labels from the inferred type.

Moving the retry outside the callback would allow a second mode check and break its budget. Likewise, retrying a whole `V.decide` workflow can evaluate the predicate again. A cache miss followed by a network request can then violate `exclusive` in a single run.

## Run siblings concurrently

The profile and unread count can load in either order. Rendering needs both, so each sibling can prove it runs before `render`. Neither can prove it starts before the other.

<<< ../examples/workflows/parallel.ts

Pass a nonempty fixed tuple of tracked Effects inline, or save the tuple with `as const`. A mutable tuple can change length, so the compiler rejects it. `V.parallel` takes a snapshot at construction.

- Every sibling contributes to the budget, including siblings that fail. Two siblings with the same label share its limit.
- The group waits for every typed result. Values are returned in input order. If several siblings fail, the first typed error in input order wins, regardless of which finished first.
- The success continuation runs only after all siblings succeed. Defects and interruption follow Effect's cancellation behavior.

Use [`V.audit`](./runtime) to check the order observed in one execution. A single observation cannot establish a fixed order across runs.
