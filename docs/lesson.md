---
description: Build a checkout in three steps with V.operation, V.retry and V.verify. Test each choice against a failed save and a declined payment.
---

<script setup>
import Lesson from './.vitepress/components/Lesson.vue'
</script>

# Build a safe checkout

A payment can be declined. If it goes through, the first receipt save fails and the second succeeds. Your job is to retry the save without charging twice.

<Lesson>
<template #label>

<<< ../examples/workflows/lesson.ts#label

</template>
<template #budget>

<<< ../examples/workflows/lesson.ts#budget

</template>
<template #retryAll>

<<< ../examples/workflows/lesson.ts#retryAll

</template>
<template #retrySave>

<<< ../examples/workflows/lesson.ts#retrySave{3}

</template>
<template #all>

<<< ../examples/workflows/lesson.ts#all

</template>
<template #success>

<<< ../examples/workflows/lesson.ts#success{2}

</template>
<template #solution>

<<< ../examples/workflows/lesson.ts#solution

</template>
</Lesson>

::: details See how payment and save work
`payment` and `save` are simulated Effects. `V.operation("save")` labels one save attempt, including a failed attempt.

<<< ../examples/workflows/lesson.ts#setup
:::

## Run both outcomes

The lesson shows examples checked by TypeScript during the docs build. To run them locally, [set up the repository](./quickstart), then try both paths.

```sh
bun examples/workflows/lesson.ts            # saved 2
bun examples/workflows/lesson.ts --decline  # declined 0
```

The number counts save attempts. Try changing `atLeast: 1` to `exactly: 1` in the successful checkout rule and run `bun run typecheck`. The failed save still counts, so a successful checkout can have two attempts.

Next, [try the same budget with a native retry](./runtime). Compare the two calls that an audit observes with the one call that enforcement allows.
