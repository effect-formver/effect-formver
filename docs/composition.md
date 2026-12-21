# Transform values and clean up

Use tracked combinators when a workflow needs to change its result, perform a side effect or release a resource before [verification](./verify).

## Keep the original value

Suppose a read returns a row. Extract its ID with `V.map`, then log the ID with `V.tap`. A successful tap keeps the ID for the next step. A failed tap propagates its typed error. Cleanup runs in either case.

```ts
import { Effect } from "effect"
import * as V from "@effect-formver/effect-formver"

declare const read: Effect.Effect<{ id: number }, "Offline">
declare const log: (id: number) => Effect.Effect<void, "LogFailed">
declare const release: Effect.Effect<void>

const job = read.pipe(
  V.operation("read"),
  V.map(row => row.id),
  V.tap(id => log(id).pipe(V.operation("log"))),
  V.ensuring(release.pipe(V.operation("release"))),
  V.verify({
    release: { exactly: 1 },
    log: { exactly: 1, before: "release", on: "success" },
  }),
)
```

If the read fails, the log never runs. That's why the log rule selects success. The release rule covers both success and typed failure.

For a generic function such as `const wrap = <T>(value: T) => ({ value })`, use `V.map(tracked, wrap)`. TypeScript sees the input type when inferring the output. Building `V.map(wrap)` separately can infer `unknown`.

## Choose when to release

`V.ensuring` takes a tracked finalizer with error type `never`. It preserves the original result on the modeled paths. Placement controls the lifetime of the resource.

| Order in the pipeline | If the first attempt fails and the next succeeds |
| --- | --- |
| `V.ensuring(release)` then `V.retry({ times: 1 })` | Release twice, once after each attempt |
| `V.retry({ times: 1 })` then `V.ensuring(release)` | Release once, after the retry finishes |

When acquisition itself can fail, attach cleanup **inside** its success callback. Otherwise the workflow could try to release a resource it never acquired.

<<< ../examples/workflows/release.ts

## Decide what counts as success

`V.mapError` changes the typed error while preserving the failure path. `V.result` turns a typed failure into a successful `Result`, so a later retry has no typed failure to retry. `V.orDie` turns a typed failure into a defect, outside the static completion model.

Recovery also changes the final outcome. Here a failed save triggers a refund. A successful refund counts as a successful checkout for `on: "success"`, even though saving failed. A declined charge skips both steps.

<<< ../examples/workflows/compensation.ts
