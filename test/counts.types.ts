import { Effect, type Types } from "effect"
import { expectTypeOf } from "vitest"
import * as V from "@effect-formver/effect-formver"

declare const attempt: Effect.Effect<string, "timeout">
const read = attempt.pipe(V.operation("read"))
// An older helper may spell out the tuple of calls on an exhausted retry.
const repeated = read.pipe(V.retry({ times: 9 }))
expectTypeOf(repeated).toExtend<V.Tracked<string, "timeout", never, "read"[], {
  success: { read: 1[] }
  failure: { read: Types.TupleOf<10, 1> }
}>>()

const million = read.pipe(V.retry({ times: 999 }), V.retry({ times: 999 }))
expectTypeOf<V.Calls<typeof million>>().toEqualTypeOf<{ read: 1_000_000 }>()
million.pipe(
  V.assertBetween("read", 1, 1_000_000),
  V.assertAtLeast("read", 1_000_000, { on: "failure" }),
)
// @ts-expect-error Even the successful path can take a million calls.
million.pipe(V.verify({ read: { atMost: 999_999, on: "success" } }))
// @ts-expect-error The endpoints must be ordered.
V.assertBetween("read", 10_000, 9_999)

const max = 9_007_199_254_740_991
const largest = read.pipe(V.retry({ times: 9_007_199_254_740_990 }))
largest.pipe(V.verify({ read: { exactly: max, on: "failure" } }))
expectTypeOf<V.Infer<typeof largest>["operations"]["read"]["max"]>().toEqualTypeOf<typeof max>()
// @ts-expect-error A final attempt would exceed the safe integer range.
read.pipe(V.retry({ times: max }))
// @ts-expect-error Adding another call would lose precision.
largest.pipe(V.andThen(read))
// @ts-expect-error Nested retry counts must not silently round.
million.pipe(V.retry({ times: 10_000_000_000 }))
// @ts-expect-error This is not a safe integer.
V.operation("read", { atMost: 9_007_199_254_740_992 })
// @ts-expect-error Reject negative counts.
V.retry({ times: -1 })
// @ts-expect-error Reject fractional counts.
V.assertAtMost("read", 1.1)
// @ts-expect-error All rules need safe integers.
read.pipe(V.verify({ read: { atMost: 1e21 } }))
// @ts-expect-error Extremely small fractions must not be interpreted as integers.
V.retry({ times: 1e-7 })

// No retries are actually possible, even with the largest safe limit.
Effect.succeed("done").pipe(V.operation("ready"), V.retry({ times: max }), V.assertExactly("ready", 1))
