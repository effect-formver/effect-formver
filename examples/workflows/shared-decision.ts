import { Effect } from "effect"
import * as V from "@effect-formver/effect-formver"

const cache = (page: number) => Effect.succeed(`cached page ${page}`).pipe(V.operation("cache"))
const network = (page: number) => Effect.succeed(`downloaded page ${page}`).pipe(V.operation("network"))

for (const offline of [true, false]) {
  const mode = Effect.succeed(offline).pipe(V.operation("mode"))

  // Two callbacks give the verifier two independent choices.
  const separate = mode.pipe(
    V.flatMap(() => offline ? cache(1) : network(1)),
    V.flatMap(() => offline ? cache(2) : network(2)),
  )
  // @ts-expect-error The callback types allow a mix of cache and network.
  separate.pipe(V.verify({ cache: { exclusive: "network" } }))

  // Each callback uses the same choice, even if the original input changes.
  const page = (n: number) => V.branch({ onTrue: () => cache(n), onFalse: () => network(n) })
  const pages = mode.pipe(
    V.decide(isOffline => isOffline),
    page(1),
    page(2),
    V.endDecision,
    V.verify({ cache: { exclusive: "network" } }),
  )
  console.log(await Effect.runPromise(pages.effect))
}
