import { Effect } from "effect"
import * as V from "@effect-formver/effect-formver"

// Release after either modeled outcome of use. A busy resource still fails.
for (const available of [true, false]) {
  const acquire = Effect.succeed({ id: 42 }).pipe(V.operation("acquire"))
  const job = acquire.pipe(
    V.flatMap(resource => {
      const use = Effect.suspend(() =>
        available ? Effect.succeed("done") : Effect.fail("busy")
      ).pipe(V.operation("use"))
      const release = Effect.sync(() => console.log("released", resource.id)).pipe(
        V.operation("release", { atMost: 1 }),
      )
      return use.pipe(V.ensuring(release))
    }),
    V.verify({
      acquire: { before: "release" },
      release: { exactly: 1 },
    }),
  )
  console.log(await Effect.runPromise(Effect.match(job.effect, {
    onSuccess: value => value,
    onFailure: error => error,
  })))
}
