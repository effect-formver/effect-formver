import { Effect } from "effect"
import { expectTypeOf } from "vitest"
import * as V from "@effect-formver/effect-formver"

declare const read: Effect.Effect<number, "offline", "db">
declare const send: Effect.Effect<string, "busy", "queue">
const fetch = read.pipe(V.operation("read"))
const notify = send.pipe(V.operation("notify"))
const mark = Effect.succeed(true).pipe(V.operation("mark"))
const batch = V.parallel([fetch.pipe(V.andThen(mark)), notify])
expectTypeOf<Effect.Success<typeof batch>>().toEqualTypeOf<[boolean, string]>()
expectTypeOf<Effect.Error<typeof batch>>().toEqualTypeOf<"offline" | "busy">()
expectTypeOf<Effect.Services<typeof batch>>().toEqualTypeOf<"db" | "queue">()
batch.pipe(V.verify({
  read: { exactly: 1, before: "mark", implies: "notify" },
  notify: { exactly: 1, on: "failure" },
  mark: { exactly: 1, on: "success" },
}))
// @ts-expect-error Siblings can run in either order.
batch.pipe(V.assertBefore("read", "notify"))
// @ts-expect-error Reversing the claim is equally unsafe.
batch.pipe(V.assertBefore("notify", "read"))
// @ts-expect-error If read fails, mark is skipped.
batch.pipe(V.verify({ mark: { exactly: 1 } }))
// @ts-expect-error If only notify fails, mark still runs.
batch.pipe(V.assertNever("mark", { on: "failure" }))
// @ts-expect-error Both siblings run.
batch.pipe(V.assertExclusive("read", "notify"))
expectTypeOf<V.Infer<typeof batch>["operations"]["read"]["before"]>().toEqualTypeOf<"mark">()

const cleanup = Effect.succeed("done").pipe(V.operation("cleanup"))
const retried = batch.pipe(V.retry({ times: 511 }), V.ensuring(cleanup))
retried.pipe(V.verify({
  read: { exactly: 512, on: "failure", before: "cleanup" },
  notify: { atMost: 512, before: "cleanup" },
  cleanup: { exactly: 1 },
}))

// A single branch can introduce both labels while another starts with the second.
const opposite = V.parallel([fetch.pipe(V.andThen(notify)), notify])
// @ts-expect-error The standalone notify can start before read.
opposite.pipe(V.assertBefore("read", "notify"))
opposite.pipe(V.verify({ notify: { exactly: 2, on: "success" } }))

const once = read.pipe(V.operation("read", { atMost: 1 }))
// @ts-expect-error Contracts apply across all siblings.
V.parallel([once, fetch])
declare const selected: readonly [typeof once, typeof fetch] | readonly [typeof mark, typeof mark]
// @ts-expect-error Choosing a safe tuple cannot conceal a second read in the other tuple.
V.parallel(selected)
declare const valid: readonly [typeof once, typeof mark] | readonly [typeof mark, typeof mark]
const choice = V.parallel(valid)
choice.pipe(V.assertAtMost("read", 1))
// @ts-expect-error The first choice can fail and retry read.
choice.pipe(V.retry({ times: 1 }))
// @ts-expect-error A retry also has to satisfy the parallel contract.
V.parallel([once, mark]).pipe(V.retry({ times: 1 }))
const failed = V.parallel([Effect.fail("stop").pipe(V.operation("stop")), mark, fetch])
expectTypeOf<V.Infer<typeof failed>["outcomes"]>().toEqualTypeOf<"failure">()
failed.pipe(V.verify({ mark: { exactly: 1 }, read: { exactly: 1 } }))
// @ts-expect-error There is no successful completion.
failed.pipe(V.assertExactly("mark", 1, { on: "success" }))

declare const raw: any
// @ts-expect-error Native Effects may hide operations.
V.parallel([mark, read])
// @ts-expect-error An erased sibling must not bypass a budget.
V.parallel([once, raw])
// @ts-expect-error An erased collection is not a tuple.
V.parallel(raw)
declare const dynamic: (typeof mark)[]
// @ts-expect-error An unbounded array has no static upper bound.
V.parallel([mark, ...dynamic])
const mutable: [typeof once] = [once]
mutable.push(once)
// @ts-expect-error TypeScript still thinks this two-item array has length one.
V.parallel(mutable)
// @ts-expect-error The single invocation cannot fit alongside the largest safe count.
V.parallel([fetch.pipe(V.retry({ times: 9_007_199_254_740_990 })), fetch])
