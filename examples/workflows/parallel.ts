import { Effect } from "effect"
import * as V from "@effect-formver/effect-formver"

const profile = Effect.succeed("Ada").pipe(V.operation("profile"))
const unread = Effect.succeed(3).pipe(V.operation("unread"))
const render = ([name, count]: [string, number]) =>
  Effect.succeed(`${name} has ${count} unread messages`).pipe(V.operation("render"))

const page = V.parallel([profile, unread]).pipe(
  V.flatMap(render),
  V.verify({
    profile: { exactly: 1, before: "render" },
    unread: { exactly: 1, before: "render" },
    render: { exactly: 1 },
  }),
)

console.log(await Effect.runPromise(page.effect))

