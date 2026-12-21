import { Effect } from "effect"
import type { Multiply, Tally } from "#formver/internal/arithmetic"
import type { Compose, LiteralOption } from "#formver/internal/checks"
import type {
  Add, Compact, Contract, Contracts, Counts, EventOf, Get, History, Keys, Outcomes, Paths,
  Trace, TraceLength, Tracked, Workflow,
} from "#formver/internal/model"

type Attempts<Steps extends Trace, Times extends number, Done extends 1[] = [], Out extends Trace = []> =
  Out["length"] extends TraceLength
    ? Done["length"] extends Times ? Compact<[...Out, ...Steps]>
      : Attempts<Steps, Times, [...Done, 1], [...Out, ...Steps]>
    : Steps[number][]

type Retried<W extends Workflow, Times extends number> =
  W extends Tracked<unknown, infer E, unknown, infer Steps, Outcomes, Contract>
    ? [E] extends [never] ? Steps
      : Times extends TraceLength ? Steps extends Trace ? Attempts<Steps, Times> : never
      : Steps[number][]
    : never

// For a pair of labels, at most two failed attempts can introduce a first
// occurrence. Each count reaches its extrema by repeating one failed choice.
type Repeat<F extends Counts, N extends number> =
  N extends 0 ? History<[], never> : N extends 1 ? F : [F] extends [never] ? never : {
    [K in Keys<F>]: Multiply<Get<F, K>["length"], N> extends infer Count extends number ? Tally<Count> : never
  } & History<[EventOf<F>, EventOf<F>], Keys<F>>

// The first and last possible successes cover the count extrema. Repeating
// the last failure of a shorter witness preserves the first-occurrence order.
type RetryPaths<P extends Outcomes, Times extends number> =
  Times extends 0 ? P : P extends Outcomes ? {
    success: Add<History<[], never> | Repeat<P["failure"], Times>, P["success"]>
    failure: Add<Repeat<P["failure"], Times>, P["failure"]>
  } : never

type RetriedWorkflow<W extends Workflow, Times extends number> = Tracked<
  Effect.Success<W>, Effect.Error<W>, Effect.Services<W>, Retried<W, Times>,
  RetryPaths<Paths<W>, Times>, Contracts<W>
>

export interface Retry<Times extends number> {
  <W extends Workflow>(self: Compose<W, RetriedWorkflow<W, Times>>): RetriedWorkflow<W, Times>
}

/** Retry typed failures up to times additional times. Keep times a literal. */
export function retry<const Times extends number>({ times }: LiteralOption<"times", Times>): Retry<Times> {
  // Effect treats an omitted count as unbounded. Check untyped callers too.
  if (!Number.isSafeInteger(times) || times < 0) {
    throw new TypeError("A retry count must be a non-negative safe integer")
  }
  return <W extends Workflow>(self: Compose<W, RetriedWorkflow<W, Times>>) =>
    Effect.retry(self, { times }) as RetriedWorkflow<W, Times>
}
