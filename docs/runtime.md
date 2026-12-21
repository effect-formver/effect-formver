# Audit or enforce a run

Can a native retry charge a customer twice? `V.audit` tells you what happened in one execution. `V.enforce` can stop the second charge before it starts. Use [static checks](./) to catch unsafe tracked workflows before running them.

## Start with a native retry

Label the individual payment **before** calling `Effect.retry`. Native combinators can erase the static tracking information, but the label still runs on each attempt. Wrap the entire retry in the observer so all attempts share a single budget.

<<< ../examples/workflows/audit.ts

These are two separate runs of a simulated payment that always fails. Running an audit executes real side effects too. Avoid auditing a live payment and then executing it again to enforce the rule.

| Step | What runs | What the caller receives |
| --- | --- | --- |
| `V.audit()` | Both attempts | A report with `outcome: "failure"`, `counts.charge === 2` and an `atMost` violation |
| `V.enforce()` | Only the first attempt | A typed `V.VerificationError`. Its `report.outcome` is `"blocked"` and `report.counts.charge` is 1. |

A blocked attempt appears in the violation's proposed count (`actual: 2` here). It never enters the leaf and does not increase `counts`.

## Choose when to check a rule

Both functions accept a rule map and options. With no rules, they still check the budgets carried by the operations they encounter. To apply a limit from the first call, pass it explicitly. This matters if a later operation with the same label declares a tighter budget.

```ts
const guard = (limit: number) => V.enforce(
  { charge: { atMost: limit } },
  { onReport: report => console.log(report.outcome, report.counts) },
)
```

Runtime rules accept dynamic non-negative safe integers. Use plain objects with enumerable string keys. A missing label counts as zero and has no entry in `counts`. Check spelling, especially for `never`. Unlike `V.verify`, a runtime check can name an operation that never occurs.

| When `V.enforce` checks | Rules |
| --- | --- |
| Before a call | Unconditional `atMost`, the upper bound of `exactly`, `never`, `before` and `exclusive` |
| At completion | `atLeast`, the lower bound of `exactly`, `implies` and every rule filtered by outcome |

For example, `on: "success"` requires knowing how the workflow ends. Such a rule can report a duplicate charge but cannot undo it. Use an unconditional budget for prevention.

## Read the report

Each execution gets fresh counters shared with its observed child fibers. `V.audit` returns four fields.

- `exit` holds the Effect result or cause.
- `outcome` classifies the run as `success`, `failure`, `defect`, `interrupted`, `timeout` or `blocked`. Runtime rules can select any of these with `on` or use the default `"all"`.
- `counts` records how many times each labeled leaf started, including failed attempts.
- `violations` lists the rules that failed. A typed failure can have no violations, and a successful audited run can have violations.

`V.enforce` passes through a valid result, including an ordinary typed failure. Catch `"VerificationError"` to inspect a violation through `error.report`. Defects and interruption still propagate. The optional `onReport` callback receives the final report even when external cancellation interrupts the caller.

## Timeouts and cleanup

Use `V.audit({}, { timeout: "1 second" })` when you only need a deadline. This example also checks that the finalizer runs once.

<<< ../examples/workflows/timeout.ts

A timeout requests interruption and waits for cleanup. A cleanup defect takes precedence over the timeout. Synchronous infinite loops and uninterruptible work can outlast the deadline. External cancellation still propagates.

## Keep observers in scope

`V.operation` wraps the original Effect, so the labeled Effect has a different object identity. Only `V.audit` and `V.enforce` allocate counters.

Only labeled work in the observed execution counts. Unlabeled effects, a separate runtime and detached work after the report are outside its scope. No report proves termination, payment settlement or safety across separate runs.

Use `V.provideService` for one service or `V.setContext(context)` to replace all services with a context that satisfies the Effect's requirements. The latter carries observers through the replacement and preserves existing static information. It cannot recover tracking already lost.

Scope finalizers use the guard active when the scope closes. If an open scope overrides the supervisor or tracer, a child fiber may lose one way of inheriting the observer. A native `Effect.setContext` in that child can discard the remaining observer. Use `V.setContext` or install the guard inside the replacement before forking.
