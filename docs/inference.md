# Inferred types and limits

Use `V.Infer` to see what the compiler knows before turning a fact into a requirement. Inferred types change with your code. A budget or verification rule can make that change fail the build.

## Inspect a retry

Open [inference.ts](https://github.com/felixfong227/effect-formver/blob/main/examples/workflows/inference.ts) and hover the exported types in your editor.

<<< ../examples/workflows/inference.ts

| Type | What to look for |
| --- | --- |
| `Native` | The native pipeline lost the evidence. Its operations are `unknown`. |
| `Save` | Zero to three saves across all completions. |
| `OnSuccess` | One to three saves on successful completions. |
| `ChargeLimit` | Retrying the whole checkout raises the maximum to three. |

`V.Calls<typeof checkout>` gives just the upper bounds. `V.Infer` also exposes the success, error and service types, modeled outcomes and relationships. Selecting an impossible outcome gives `operations: never`.

## What a check covers

- One run up to the check, with at most 64 leaf executions in the expanded workflow. Running the same Effect twice starts two separate runs.
- Successful completions and typed failures. The model excludes defects, interruption, concurrency and termination guarantees.
- All branches allowed by the callback types. Conditions involving runtime values may rule out a path that the compiler still considers possible.

The compiler trusts the labels and declared types. Label the Effect representing one call. Hidden calls inside a leaf, type casts, `any` or native combinators that discard tracking can bypass a check. A charge count alone cannot prove that a payment settled.
