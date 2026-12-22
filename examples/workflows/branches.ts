import { Effect } from "effect"
import * as V from "@effect-formver/effect-formver"

const cache = Effect.succeed("cached").pipe(V.operation("cache"))
const network = Effect.succeed("downloaded").pipe(V.operation("network"))
const render = Effect.sync(() => console.log("render")).pipe(V.operation("render"))

for (const offline of [true, false]) {
  // Choose an Effect before composing the workflow. Both choices can succeed.
  const load = offline ? cache : network
  const page = load.pipe(
    V.andThen(render),
    V.verify({
      render: { exactly: 1 },
      network: { atMost: 1, exclusive: "cache" },
    }),
  )

  // @ts-expect-error Even a successful page can skip the network.
  page.pipe(V.verify({ network: { atLeast: 1, on: "success" } }))

  console.log(offline ? "offline" : "online")
  await Effect.runPromise(page.effect)
}
