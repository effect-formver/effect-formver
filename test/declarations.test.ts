import { it } from "@effect/vitest"
import { checkTypes } from "./check-types"

it("consumers can export reusable steps and checked workflows in declarations", () => {
  checkTypes(`
    import { Effect } from "effect"
    import * as V from "effect-formver"

    declare const api: Effect.Effect<number, "offline">
    const release = Effect.succeed(1).pipe(V.operation("release"))
    export const load = V.operation("load", { atMost: 2 })
    export const double = V.map((n: number) => n * 2)
    export const save = V.tap((n: number) => Effect.succeed(n).pipe(V.operation("save")))
    export const cleanup = V.ensuring(release)
    export const again = V.retry({ times: 1 })
    export const next = V.andThen(release)
    export const bind = V.flatMap((n: number) => Effect.succeed(n).pipe(V.operation("store")))
    export const fallback = V.catch((error: string) => release)
    export const handle = V.matchEffect({ onSuccess: (n: number) => release, onFailure: (e: string) => release })
    export const check = V.verify({ release: { exactly: 1 } })
    export const job = api.pipe(load, double, save, again, cleanup, check)
  `, { consumer: `
    import { Effect } from "effect"
    import * as V from "effect-formver"

    Lib.job.pipe(V.verify({ load: { atMost: 2 }, release: { exactly: 1 } }))
    // @ts-expect-error A retry can run the exported operation twice.
    Lib.job.pipe(V.assertAtMost("load", 1))
    declare const api: Effect.Effect<number, "offline">
    api.pipe(Lib.load, Lib.double, Lib.save, Lib.again, Lib.cleanup, Lib.check)
    // @ts-expect-error The exported load operation retains its two-call contract.
    api.pipe(Lib.load, V.retry({ times: 2 }))
  ` })
})
