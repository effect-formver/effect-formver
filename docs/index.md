---
description: Compare V.verify and V.operation on the same Effect checkout. Move a retry and see why TypeScript rejects a second charge.
---

<script setup>
import Checkout from './.vitepress/components/Checkout.vue'
</script>

# Two ways to verify at compile time

::: warning
effect-formver is experimental and under active development. Its API and verification behavior may change. **Do not use it in production.**
:::

**effect-formver** checks Effect workflows at compile time. Use `V.verify` for one workflow or `V.operation` for a reusable call limit.

A customer pays, but the receipt fails to save. **Can a retry charge them again?** Compare the two APIs, then select **Retry entire checkout**.

<Checkout>
<template #verify>

<<< ../examples/workflows/compare.ts#verify{4}

</template>
<template #operation>

<<< ../examples/workflows/compare.ts#operation{1}

</template>
<template #verify-rejected>

<<< ../examples/workflows/compare.ts#verify-rejected{7}

</template>
<template #operation-rejected>

<<< ../examples/workflows/compare.ts#operation-rejected{7}

</template>
</Checkout>

::: details Show imports, payment and save
Paste this setup before either example. The first save fails and the next succeeds.

<<< ../examples/workflows/compare.ts#setup
:::

## Where does the rule belong?

- **Only this checkout** — [use `V.verify`](./verify) after the last retry. You can also require a save on success or check the order of operations. Run the result with `checked.effect`.
- **Every workflow using this charge step** — [use `V.operation`](./operation) with `atMost`. The compiler checks each tracked composition as you build it. Run the Effect directly.
- **Both** — [combine the checks](./checkout) to cap charges everywhere and require a receipt only on successful checkouts.

## What about a native retry?

Native `Effect.retry` can erase the information TypeScript needs. Label the payment **before** the retry and [observe or guard the whole run](./runtime). With a one-charge budget, `V.audit()` reports both attempts and the violation. `V.enforce()` blocks the second attempt before the payment starts again.

For more complex tracked workflows, see how to [release resources after retries](./composition) or [share a decision and run independent steps in parallel](./control-flow).

## Try it yourself

[Build a safe checkout in three steps](./lesson). Choose where to put the budget, what to retry, and which outcomes require a receipt.

[Run the examples](./quickstart) with Bun and TypeScript 7. The comparison above shows four prewritten cases checked during the docs build. Changing the controls selects an example without running a compiler or making a payment in your browser.

Coding agents can use the [site index](/llms.txt) to find documentation. The installed package includes a usage guide at `node_modules/@effect-formver/effect-formver/AGENTS.md`.
