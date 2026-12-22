# Run the examples

Run the examples from the repository root so imports from `"@effect-formver/effect-formver"` resolve to the local source. To install the pre-release package in another project, run `bun add @effect-formver/effect-formver@alpha effect` or `npm install @effect-formver/effect-formver@alpha effect`.

## Set up

Use Git, Bun 1.4.5 and Node.js 24. The lockfile includes Effect 4 and TypeScript 7.

```sh
git clone https://github.com/effect-formver/effect-formver.git
cd effect-formver
bun install --frozen-lockfile
bun run typecheck
```

If you already have the repository, start with the install command.

## Run one checkout two ways

```sh
bun examples/workflows/compare.ts
```

Both versions print `saved`. Each simulates one failed save followed by a successful retry. Neither calls a payment service.

::: code-group

<<< ../examples/workflows/compare.ts#setup [Shared setup]

<<< ../examples/workflows/compare.ts#verify [V.verify]

<<< ../examples/workflows/compare.ts#operation [V.operation]

:::

To try your own version, create a file under `examples/`, paste the shared setup and one of the other tabs into it, then run `bun run typecheck`.

## See a real type error

Running TypeScript with Bun skips typechecking. To see the difference, open [compare.ts](https://github.com/effect-formver/effect-formver/blob/main/examples/workflows/compare.ts) and remove the first `// @ts-expect-error` comment. Run `bun run typecheck` again. Look for this text near the end of the diagnostic.

```text
charge may run 2 times (atMost: 1)
```

Restore the comment and remove the second one. The same retry now violates an operation budget.

```text
charge may run 2 times (budget: 1)
```

Restore both comments when you're done. Each directive makes the build fail if TypeScript ever starts accepting that example.

## Explore other workflows

Run these simulations from the same checkout.

```sh
bun examples/workflows/release.ts          # release after success or failure
bun examples/workflows/shared-decision.ts  # keep both pages on one source
bun examples/workflows/parallel.ts         # render after both requests
bun examples/workflows/audit.ts            # observe two attempts, then block the second
bun examples/workflows/timeout.ts          # wait for cleanup after interruption
```

The guides explain [cleanup](./composition), [decisions and parallel work](./control-flow) and [runtime reports](./runtime).

- [Compensation](https://github.com/effect-formver/effect-formver/blob/main/examples/workflows/compensation.ts) refunds a failed save and skips refunds on a decline.
- [Resource release](https://github.com/effect-formver/effect-formver/blob/main/examples/workflows/release.ts) releases once after either success or typed failure.
- [Branches](https://github.com/effect-formver/effect-formver/blob/main/examples/workflows/branches.ts) checks that a page uses either the cache or the network.
- [Exhausted retries](./reference#outcomes) shows why a failed read can prevent publication.
