# Inferred types and limits

Use `V.Infer` to see what the compiler knows before turning a fact into a requirement. Neither `V.Infer` nor `V.Calls` executes the Effect. For the actual counts from one run, use [`V.audit`](./runtime).

## Inspect a retry

Open [inference.ts](https://github.com/effect-formver/effect-formver/blob/main/examples/workflows/inference.ts) and hover the exported types in your editor.

<<< ../examples/workflows/inference.ts

| Type | What to look for |
| --- | --- |
| `Native` | The native pipeline lost the evidence. Its operations are `unknown`. |
| `Save` | Zero to three saves across all completions. |
| `OnSuccess` | One to three saves on successful completions. |
| `ChargeLimit` | Retrying the whole checkout raises the maximum to three. |

`V.Calls<typeof checkout>` gives just the upper bounds. If you choose between workflows, the result can be a union of bounds.

## Read the inferred facts

`V.Infer` exposes the original Effect types in `success`, `error` and `services`. Inspect `outcomes` for possible completions and `operations` for call counts and relationships.

- The second type argument selects `"all"` (the default), `"success"` or `"failure"`. An impossible selection gives `operations: never`.
- A relationship of `never` means no matching label was inferred. Relationships omit labels that cannot run on the selected paths.
- If the compiler loses the tracking needed to recover names or counts, it reports `operations: unknown`.

Keep the inferred type when passing a workflow through helpers. A manual `Tracked` annotation can discard order or counts. A finite tuple of literal names still gives conservative bounds. If only the trace widens, intact counts can still supply names.

## What a check covers

- One run up to the check. [Count limits](./reference#counts) apply per label. Running the same Effect twice starts two separate runs.
- Success and typed failure. A type of `never` makes that outcome unreachable. A static check cannot prove termination or cover defects and interruption.
- Every branch allowed by the callback types. Independent callbacks can choose differently. [Share a decision](./control-flow) to model a correlation or use `V.parallel` to account for both sibling start orders.

## Keep tracking intact

A tracked Effect can return an `any` payload and retain its call history. Erasing the entire workflow or a callback's returned Effect with `any` loses that history. Checked boundaries reject erased labels, counts, policies, rules and verification evidence. Narrow external data to literals for static checks.

The compiler trusts the labels and declared types. Hidden calls inside a leaf, misleading annotations, casts or calling `.pipe` directly on `any` can bypass verification. Counting charge attempts cannot establish whether payment settled.
