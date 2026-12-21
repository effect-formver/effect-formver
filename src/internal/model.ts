import type { Effect, Types } from "effect"
import type { Add as Plus, Maximum, Minimum, Tally } from "#formver/internal/arithmetic"

// The trace exists only in the type system. Its order is for composition,
// not a prediction of which attempts will actually run.
declare const calls: unique symbol
export type Trace = readonly string[]
declare const paths: unique symbol
declare const events: unique symbol
declare const labels: unique symbol
declare const contracts: unique symbol

// Each entry holds invocation count bounds as tuple lengths. A missing
// label counts as zero. An impossible outcome is never, not an empty tuple.
export type Counts = Record<string, 1[]>
export type Outcomes = { success: Counts; failure: Counts }
type BroadName<N extends string> = N extends string ? {} extends Record<N, 1> ? N : never : never
export type Get<C, Name> = C extends Counts ? Name extends keyof C ? C[Name] : [] : never
/** Opaque path evidence retained when a consumer exports a workflow. */
export type History<T, Labels extends string = string> = {
  readonly [events]: T
  readonly [labels]: Labels
}
// A structural annotation can retain history while dropping count fields.
// Every original label needs a concrete key. An index signature alone
// would also claim a count for absent labels.
export type EventOf<C> = C extends History<infer T, infer Labels>
  ? [BroadName<Keys<C>>] extends [never] ? [Labels] extends [keyof C] ? T : unknown : unknown
  : unknown

// keyof on a union would drop labels absent from any early exit.
export type Keys<C> = C extends Counts ? keyof C & string : never
// All count rules hold on an interval exactly when both endpoints pass.
// Keeping the interior sums would double the number of counts at each retry.
// A widened length signals either erased evidence or unsafe arithmetic.
type Sum<L extends 1[], R extends 1[]> =
  Plus<L["length"], R["length"]> extends infer N extends number ? Tally<Minimum<N>> | Tally<Maximum<N>> : never
export type Add<L extends Counts, R extends Counts, H = [EventOf<L>, EventOf<R>]> =
  [L] extends [never] ? never : [R] extends [never] ? never : {
    [K in Keys<L> | Keys<R>]: Sum<Get<L, K>, Get<R, K>>
  } & History<H, Keys<L> | Keys<R>>

export type Sequence<L extends Outcomes, R extends Outcomes> =
  L extends Outcomes ? R extends Outcomes ? {
    success: Add<L["success"], R["success"]>
    failure: L["failure"] | Add<L["success"], R["failure"]>
  } : never : never

export type Contract = { name: string; atMost: number }

/** A regular Effect carrying an upper bound on named operations in one run. */
export interface Tracked<
  A, E, R, Steps extends Trace, P extends Outcomes = Outcomes, C extends Contract = never,
> extends Effect.Effect<A, E, R> {
  readonly [contracts]: C
  readonly [paths]: P
  readonly [calls]: Steps
}

export type Workflow<A = unknown, E = unknown> = Tracked<A, E, unknown, Trace, Outcomes, Contract>

export type AnyEffect = Effect.Effect<unknown, unknown, unknown>

export type TraceOf<W extends Workflow> = W[typeof calls]
export type Contracts<W extends Workflow> = W[typeof contracts]
export type Untracked = { [calls]?: never }

// A four-argument Tracked annotation retains the original trace but erases
// the outcome information. Only zero and the upper bound are safe endpoints.
type Count<T, Name, N extends 1[] = []> =
  T extends readonly [infer Head, ...infer Tail]
    ? Count<Tail, Name, Name extends Head ? [...N, 1] : N>
    : T extends readonly [] ? N : 1[]

// A broad name can alias a literal anywhere in the tuple. Mapping the tuple
// by that key would drop the literal's own count.
type TraceCounts<T extends Trace> = [BroadName<T[number]>] extends [never]
  ? { [K in T[number]]: [] | Count<T, K> }
  : Counts

type FromTrace<A, E, T extends Trace> = T extends Trace ? {
  success: [A] extends [never] ? never : TraceCounts<T>
  failure: [E] extends [never] ? never : TraceCounts<T>
} : never

export type Paths<W extends Workflow> =
  W extends Tracked<infer A, infer E, unknown, infer T, infer P, Contract>
    // Fall back to the trace when the original counts are incomplete.
    ? unknown extends EventOf<P[keyof Outcomes]> ? FromTrace<A, E, T> : P
    : never

// If a helper widens just the trace, recover the concrete operation names
// from its count maps. Looking up a pattern against a literal key gives zero.
export type Names<W extends Workflow, T extends string = W[typeof calls][number]> =
  [BroadName<T>] extends [never] ? T : Keys<Paths<W>[keyof Outcomes]>

export type Index<K> = K extends `${infer N extends number}` ? N : never
// Preserve short tuples for old Tracked annotations. Longer workflows only
// need the labels here. Paths retains the counts and ordering for each outcome.
export type TraceLength = 64 | Index<keyof Types.TupleOf<64, 1>>
export type Compact<T extends Trace> = T["length"] extends TraceLength ? T : T[number][]

// Merge labels at the same position across alternatives. Only the legacy
// trace is widened. Paths keeps the actual choices for relationship proofs.
type Slot<T, K> = T extends unknown ? K extends keyof T ? T[K] : never : never
type Slots<T extends Trace, Whole extends Trace = T> = {
  [K in keyof T]: K extends `${number}` ? Slot<Whole, K> : T[K]
}
export type CompactChoices<T extends Trace> = T["length"] extends TraceLength ? Slots<T> : T[number][]

// A callback can choose a different branch on each attempt. Keep both outcomes
// together so a failed choice can be followed by a different successful one.
export type Dynamic<W extends Workflow> = {
  success: Paths<W>["success"]
  failure: Paths<W>["failure"]
}

// A union containing any collapses to any. Check before composition can
// replace the original metadata with a new trace or path summary.
type PathEvidence<C> = C extends Counts ? C[keyof C] : never
export type Evidence<W extends Workflow> =
  | W[typeof calls][number]
  | PathEvidence<W[typeof paths][keyof Outcomes]>
  | W[typeof contracts]["name" | "atMost"]

// Infer inline callbacks from pipe. Without an upstream type, defer checking
// to the second overload, which infers the workflow when the step is applied.
export type Inline<L, Handler> = Workflow extends L ? never : Handler
