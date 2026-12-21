# Combine both checks

Keep the one-charge limit on the payment step and require a receipt only when this checkout succeeds. Both rules must hold. A looser `V.verify` rule cannot raise a budget.

## Follow the checkout

<<< ../examples/workflows/checkout.ts{5,18,25}

The charge budget applies even on a decline. The save lives inside `V.flatMap`, so a failed payment never reaches it. A successful payment supplies the ID for both save attempts.

## Run both paths

::: code-group

```sh [Approved]
bun run example
# charge
# save pay-42 1
# save pay-42 2
# saved pay-42
```

```sh [Declined]
bun examples/workflows/checkout.ts --decline
# charge
# declined
```

:::

## Change the requirement

Try removing `on: "success"` in [checkout.ts](https://github.com/effect-formver/effect-formver/blob/main/examples/workflows/checkout.ts) and run `bun run typecheck`. The rule now demands a save on every completion, including a decline. The compiler can see a path with zero saves.

If you need to inspect the counts before deciding on a rule, [look at the inferred types](./inference).
