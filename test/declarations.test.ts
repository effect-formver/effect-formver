import { it } from "@effect/vitest"
import { checkTypes } from "./check-types"

it("consumers can export reusable steps and checked workflows in declarations", () => {
  checkTypes(`
    import { Context, Effect } from "effect"
    import * as V from "@effect-formver/effect-formver"

    declare const api: Effect.Effect<number, "offline">
    const release = Effect.succeed(1).pipe(V.operation("release"))
    export const load = V.operation("load", { atMost: 2 })
    export const pair = V.parallel([api.pipe(load), release])
    export const errorCode = V.mapError((e: string) => e.length)
    export const positive = V.decide((n: number) => n > 0)
    export const select = V.branch({ onTrue: (n: number) => release, onFalse: (n: number) => release })
    export const decision = api.pipe(load, positive, select)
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
    export const wrapped = V.map(api.pipe(load), <T>(value: T) => ({ value }))
    export const observe = V.audit({ load: { atMost: 1 } })
    export const guard = V.enforce({}, { timeout: "1 second" })
    export const replace = V.setContext(Context.empty())
    const poll = api.pipe(V.operation("poll"), V.retry({ times: 999 }))
    export const batch = V.parallel([poll, poll, release]).pipe(V.retry({ times: 999 }))
    export const many = batch.pipe(V.assertAtLeast("poll", 2))
  `, { consumer: `
    import { Effect } from "effect"
    import * as V from "@effect-formver/effect-formver"

    Lib.pair.pipe(Lib.replace, Lib.errorCode, V.result, V.verify({ load: { exactly: 1 } }))
    // @ts-expect-error A parallel sibling can start first.
    Lib.pair.pipe(V.assertBefore("load", "release"))
    Lib.decision.pipe(V.endDecision, V.assertAtMost("release", 1))
    Lib.wrapped.pipe(V.map(({ value }) => value.toFixed()), Lib.observe)
    Lib.many.effect.pipe(V.verify({ poll: { atMost: 2_000_000 } })).effect.pipe(Lib.guard)
    // @ts-expect-error Both requests can run a million times each.
    Lib.batch.pipe(V.assertAtMost("poll", 1_999_999))
    Lib.job.pipe(V.verify({ load: { atMost: 2 }, release: { exactly: 1 } }))
    // @ts-expect-error A retry can run the exported operation twice.
    Lib.job.pipe(V.assertAtMost("load", 1))
    declare const api: Effect.Effect<number, "offline">
    api.pipe(Lib.load, Lib.double, Lib.save, Lib.again, Lib.cleanup, Lib.check)
    // @ts-expect-error The exported load operation retains its two-call contract.
    api.pipe(Lib.load, V.retry({ times: 2 }))
  ` })
}, 30_000)
