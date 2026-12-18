# Run the examples

The package is private in this checkout. Run the examples from the repository root so the import from `"effect-formver"` resolves to the local source.

## Set up

Use Git, Bun 1.4.5 and Node.js 24. The lockfile includes Effect 4 and TypeScript 7.

```sh
git clone https://github.com/felixfong227/effect-formver.git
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

Running TypeScript with Bun skips typechecking. To see the difference, open [compare.ts](https://github.com/felixfong227/effect-formver/blob/main/examples/workflows/compare.ts) and remove the first `// @ts-expect-error` comment. Run `bun run typecheck` again. Look for this text near the end of the diagnostic.

```text
charge may run 2 times (atMost: 1)
```

Restore the comment and remove the second one. The same retry now violates an operation budget.

```text
charge may run 2 times (budget: 1)
```

Restore both comments when you're done. Each directive makes the build fail if TypeScript ever starts accepting that example.
