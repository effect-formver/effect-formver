import { Effect } from "effect"
import * as V from "effect-formver"

// One acquisition, one release on both modeled outcomes of use.
// This demonstration does not cover interruption or defects.
for (const available of [true, false]) {
  const acquire = Effect.succeed({ id: 42 }).pipe(V.operation("acquire"))
  const job = acquire.pipe(
    V.flatMap(resource => {
      const use = Effect.suspend(() =>
        available ? Effect.succeed("done") : Effect.fail("busy")
      ).pipe(V.operation("use"))
      const release = (status: string) =>
        Effect.sync(() => console.log("released", resource.id, status)).pipe(V.operation("release"))
      return use.pipe(V.matchEffect({ onSuccess: release, onFailure: release }))
    }),
    V.assertBefore("acquire", "release"),
    V.assertImplies("acquire", "release"),
    V.assertExactly("release", 1),
  )
  await Effect.runPromise(job.effect)
}
