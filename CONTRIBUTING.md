# Working on effect-formver

Use Bun 1.4.5 and Node.js 24. Run these commands from the repository root.

```sh
bun install --frozen-lockfile
bun run lint       # Oxlint with type-aware Effect rules
bun run test       # Vitest and TypeScript checks
bun run docs:dev   # local documentation
```

Running an example with Bun skips typechecking. Run `bun run typecheck` to check the library, examples, tests and Vite config. To inspect a rejection in the [workflow tests](test/verify.types.ts), temporarily remove the corresponding `// @ts-expect-error` comment.

## Documentation site

The VitePress guides import examples from this repository. Run `bun run docs:build` to typecheck them and generate the site, then `bun run docs:preview` to serve the build locally under `/effect-formver/`.

Keep [the site index](docs/public/llms.txt) in sync with the guides. VitePress serves it at `/effect-formver/llms.txt`.

For GitHub Pages, select **GitHub Actions** under **Settings → Pages → Build and deployment → Source**. The [documentation workflow](.github/workflows/docs.yml) checks pull requests and publishes the site on pushes to `main` or a manual run from `main`.

## Build the library

Run `bun run build` to create the package in `dist/`. Bun runs Vite in library mode. Vite keeps Effect external and includes the source, examples, README and [consumer guide](package/consumer-guide.md) as `AGENTS.md`. The build leaves repository instructions untouched.

TypeScript emits the full declaration tree under `dist/types/`. Source imports use `#formver/*` to reach `src/*.ts`. The package maps those same imports to `types/*.d.ts` for consumers. The bundled JavaScript must contain no unresolved `#formver/` imports.

Run `bun run pack:library` to rebuild and create a local tarball in `dist/`. The package inherits the root version and private flag. Test the tarball in a separate project with NodeNext resolution and `skipLibCheck: false`. Check a valid workflow and an unsafe retry. The [declaration test](test/declarations.test.ts) checks re-exported steps against a source copy, so it cannot detect missing files in the archive.

## Property tests

Run the property tests with `bun run vitest run test/*.property.test.ts`. The `@effect/vitest` helpers derive [native Effect generators](https://effect.website/docs/v4/schema/arbitrary) from the input schemas.

- [Checkout execution](test/checkout.property.test.ts) uses `it.effect.prop` to check 100 generated plans against the call order and final result of real Effect workflows. A separate test exhausts all nine saves.
- [Compiler budgets](test/budgets.property.test.ts) check nested retries, zero retries, exact bounds, insufficient budgets and overflow near the safe integer limit.
- [Generated workflows](test/composition.property.test.ts) vary handlers, operation reuse, retries and cleanup placement. Each shape runs every sequence of leaf outcomes (up to 4,096 executions). Compare the inferred bounds and ordered pairs with observed traces for each outcome selection.
- [Transformations](test/transformations.property.test.ts) check cleanup inside and outside retries. [Shared decisions](test/decision.property.test.ts) and [parallel retries](test/parallel.property.test.ts) check branch choice, typed failures and counts.
- [Runtime checks](test/audit.property.test.ts) compare reports and blocked calls against independent traces, including child fibers and finalizer contexts.

On failure, copy the entire token after `Replay:` into the failing test's options as a string with `arbitrary: { replay: '<token>' }`. Rerun the test, then restore `runs` to resume generation.
