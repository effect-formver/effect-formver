# Workflow rules with V.verify

Use `V.verify` when the requirement belongs to a particular workflow. Label each operation where it runs, then check the finished pipeline.

## Limit charges in this checkout

This checkout saves a receipt after charging a customer. The first save fails, so we retry the save once.

<<< ../examples/workflows/compare.ts#setup

<<< ../examples/workflows/compare.ts#verify{4,7}

`V.operation("charge")` gives the payment a name without a limit. The final check limits that name to one invocation across all modeled outcomes of this checkout. `V.verify` returns a checked value. Run its `.effect` or pipe it into another `V.verify`. To count actual calls in one execution, [audit the Effect](./runtime).

## Move the retry

Retrying both operations allows a second charge after a failed save. Building `retried` is legal because neither label has a budget. Checking it against the one-charge rule fails.

<<< ../examples/workflows/compare.ts#verify-rejected{7}

TypeScript reports `charge may run 2 times (atMost: 1)`. Move `V.retry` back inside the save step. If every use of the charge step needs that protection, [declare a budget](./operation).

## Require a save only on success

A declined charge can skip saving. The following rule requires a save on successful checkouts and counts the charge even when it fails.

<<< ../examples/assertions/at-least.ts

The `on` field selects the outcome of the **whole workflow**. A failed save followed by a successful retry contributes two invocations to a successful run. A rule that selects an impossible outcome fails the check.

See the [rule reference](./reference) for order, implication and mutual exclusion.
