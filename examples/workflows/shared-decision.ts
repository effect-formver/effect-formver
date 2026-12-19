import { Effect } from "effect"
import * as V from "effect-formver"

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

  // Choose the whole sequence once. Both pages now use the selected source.
  const pages = mode.pipe(
    V.flatMap(isOffline => isOffline
      ? cache(1).pipe(V.andThen(cache(2)))
      : network(1).pipe(V.andThen(network(2)))),
    V.verify({ cache: { exclusive: "network" } }),
  )
  console.log(await Effect.runPromise(pages.effect))
}
