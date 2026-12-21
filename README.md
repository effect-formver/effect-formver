<h1 align="center">effect-formver</h1>

<p align="center">
  Check call counts and execution order in <a href="https://effect.website/">Effect</a> workflows at compile time or guard a single run.
</p>

<p align="center">
  <a href="#install">Install</a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="#try-it-locally">Try it locally</a> ·
  <a href="examples/workflows">Examples</a> ·
  <a href="https://effect-formver.github.io/effect-formver/">Documentation</a> ·
  <a href="https://effect-formver.github.io/effect-formver/lesson.html">Interactive lesson</a>
</p>

> [!WARNING]
> effect-formver is experimental and under active development. Its API and verification behavior may change. **Do not use it in production.**

## Can a retry charge a customer twice?

A payment succeeds, but saving the receipt fails. Retrying the whole checkout could charge the customer again. Only the receipt needs a retry.

With **effect-formver**, you can catch that mistake before running the code. Give each operation a name and declare how often it can run or which steps must come first. TypeScript checks those rules across successful runs and typed failures.

## Install

`@effect-formver/effect-formver` requires Effect 4 and TypeScript 7+. Install the alpha pre-release with Bun:

```sh
bun add @effect-formver/effect-formver@alpha effect
```

Or with npm:

```sh
npm install @effect-formver/effect-formver@alpha effect
```

## Quick start

This checkout allows at most one charge per run. Every receipt save must come after a charge.

```ts
import { Effect } from "effect"
import * as V from "@effect-formver/effect-formver"

const charge = Effect.succeed("paid").pipe(
  V.operation("charge", { atMost: 1 }),
)

let attempts = 0
const save = Effect.suspend(() =>
  ++attempts === 1 ? Effect.fail("offline") : Effect.succeed("saved")
).pipe(V.operation("save"))

const checkout = charge.pipe(
  V.andThen(save.pipe(V.retry({ times: 1 }))),
  V.verify({ charge: { before: "save" } }),
)

console.log(await Effect.runPromise(checkout.effect), attempts) // saved 2
```

The first save fails and the second succeeds. Move the retry to the end of the checkout and TypeScript catches the possible second charge.

```ts
const order = charge.pipe(V.andThen(save))
order.pipe(V.retry({ times: 1 }))
// Type error: charge may run 2 times (budget: 1)
```

## Where should the rule go?

| Goal | Use |
| --- | --- |
| Carry a call limit wherever a step is reused | [`V.operation("charge", { atMost: 1 })`](examples/workflows/contracts.ts) |
| Check a particular workflow or outcome | [`V.verify({ save: { atLeast: 1, on: "success" } })`](examples/assertions/at-least.ts) |
| See what TypeScript inferred before adding a rule | [`V.Infer<typeof checkout>`](examples/workflows/inference.ts) |
| Observe a native pipeline or block a second charge at runtime | [`V.audit()` or `V.enforce()`](examples/workflows/audit.ts) |

Keep using tracked steps such as `V.retry` until `V.verify`. If you need native `Effect.retry`, label the payment first and wrap the entire retry in `V.audit()` to report violations or `V.enforce()` to block an excess charge. Each execution starts fresh.

## Try it locally

To run the examples or local documentation from a clone of the repository, use Bun. The lockfile includes Effect 4 and TypeScript 7.

```sh
bun install --frozen-lockfile
bun run typecheck
bun examples/workflows/compare.ts
bun run docs:dev
```

Running the example alone skips type checking. Open **Lesson** in the local docs to build the checkout step by step and see which changes TypeScript rejects.
