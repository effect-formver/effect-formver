import { Effect } from "effect"

// The trace exists only in the type system. Its order is for composition,
// not a prediction of which attempts will actually run.
declare const calls: unique symbol
type Trace = readonly string[]
declare const paths: unique symbol

// Each entry holds possible invocation counts as tuple lengths. A missing
// label counts as zero. An impossible outcome is never, not an empty tuple.
type Counts = Record<string, 1[]>
type Outcomes = { success: Counts; failure: Counts }
type Get<C, Name> = C extends Counts ? Name extends keyof C ? C[Name] : [] : never
type Leaf<A, E, Name extends string> = {
  success: [A] extends [never] ? never : Record<Name, [1]>
  failure: [E] extends [never] ? never : Record<Name, [1]>
}

// keyof on a union would drop labels absent from any early exit.
type Keys<C> = C extends Counts ? keyof C : never
type Add<L extends Counts, R extends Counts> =
  [L] extends [never] ? never : [R] extends [never] ? never : {
    [K in Keys<L> | Keys<R>]: [...Get<L, K>, ...Get<R, K>]
  }

type Sequence<L extends Outcomes, R extends Outcomes> =
  L extends Outcomes ? R extends Outcomes ? {
    success: Add<L["success"], R["success"]>
    failure: L["failure"] | Add<L["success"], R["failure"]>
  } : never : never

/** A regular Effect carrying an upper bound on named operations in one run. */
export interface Tracked<A, E, R, Steps extends Trace, P extends Outcomes = Outcomes> extends Effect.Effect<A, E, R> {
  readonly [paths]: P
  readonly [calls]: Steps
}

type Workflow = Tracked<unknown, unknown, unknown, Trace>

// A four-argument Tracked annotation retains the original trace but erases
// the outcome information. Only zero and the upper bound are safe endpoints.
type Count<T, Name, N extends 1[] = []> =
  T extends readonly [infer Head, ...infer Tail]
    ? Count<Tail, Name, Name extends Head ? [...N, 1] : N>
    : T extends readonly [] ? N : 1[]

type FromTrace<A, E, T extends Trace> = T extends Trace ? {
  success: [A] extends [never] ? never : { [K in T[number]]: [] | Count<T, K> }
  failure: [E] extends [never] ? never : { [K in T[number]]: [] | Count<T, K> }
} : never

type Paths<W extends Workflow> =
  W extends Tracked<infer A, infer E, unknown, infer T, infer P>
    ? Outcomes extends P ? FromTrace<A, E, T> : P
    : never

type Smaller<N extends number> = N extends number ? Exclude<UpTo<N>, N> : never
type Maximum<N extends number> = Exclude<N, Smaller<N>>

// Preserve separate upper bounds when the caller chooses between workflows.
type Upper<P extends Outcomes, Name extends string> =
  P extends Outcomes ? Maximum<Get<P[keyof Outcomes], Name>["length"]> : never

/** Inspect all per-operation upper bounds, e.g. Calls<typeof checkout>. */
export type Calls<W extends Workflow> = {
  [Name in W[typeof calls][number]]: Upper<Paths<W>, Name>
}

// A union such as 0 | 2 would stop tuple recursion at the smaller number.
type Single<T, All = T> = T extends unknown ? [All] extends [T] ? T : never : never
type Label<Name extends string> = {} extends Record<Name, 1> ? never : Single<Name>
type UpTo<N extends number, Seen extends number[] = []> =
  Seen["length"] extends N ? Seen[number] | N : UpTo<N, [...Seen, Seen["length"]]>

type Bound = UpTo<64>
type Bounded<Steps extends Trace> =
  Steps["length"] extends Bound ? unknown : { error: "Workflow exceeds 64 calls" }

/** Mark one execution of a leaf Effect as one invocation of this operation. */
export function operation<const Name extends string>(_name: Name & Label<Name>) {
  return <A, E, R>(effect: Effect.Effect<A, E, R> & { [calls]?: never }) =>
    effect as Effect.Effect<A, E, R> as Tracked<A, E, R, [Name], Leaf<A, E, Name>>
}

/** Run next on success. Both sides contribute to the upper bound. */
export function andThen<Right extends Workflow>(next: Right) {
  return <Left extends Workflow>(
    self: Left & Bounded<[...Left[typeof calls], ...Right[typeof calls]]>,
  ) => Effect.flatMap(self, () => next) as Tracked<
    Effect.Effect.Success<Right>,
    Effect.Effect.Error<Left | Right>,
    Effect.Effect.Context<Left | Right>,
    [...Left[typeof calls], ...Right[typeof calls]],
    Sequence<Paths<Left>, Paths<Right>>
  >
}

// Keep the first oversized trace for Bounded to reject. Expanding the rest
// would make the compiler build thousands of tuple entries for a known error.
type Attempts<Steps extends Trace, Times extends number, Done extends 1[] = [], Out extends Trace = []> =
  Out["length"] extends Bound
    ? Done["length"] extends Times ? [...Out, ...Steps]
      : Attempts<Steps, Times, [...Done, 1], [...Out, ...Steps]>
    : Out

type Retried<W extends Workflow, Times extends number> =
  W extends Tracked<unknown, infer E, unknown, infer Steps>
    ? [E] extends [never] ? Steps : Steps extends Trace ? Attempts<Steps, Times> : never
    : never

// Only the first and last possible successes are needed for interval checks.
// Failure exhausts every attempt. Keep a selected workflow fixed across retries.
type RetryPaths<P extends Outcomes, Times extends number, Tried extends 1[] = [], Prior extends Counts = {}> =
  P extends Outcomes ? Tried["length"] extends Times ? {
    success: P["success"] | Add<Prior, P["success"]>
    failure: Add<Prior, P["failure"]>
  } : RetryPaths<P, Times, [...Tried, 1], Add<Prior, P["failure"]>> : never

/** Retry typed failures up to times additional times. Keep times a literal. */
export function retry<const Times extends Bound>({ times }: { times: Times & Single<Times> }) {
  return <W extends Workflow>(self: W & Bounded<Retried<W, Times>>) =>
    Effect.retry(self, { times }) as Tracked<
      Effect.Effect.Success<W>, Effect.Effect.Error<W>, Effect.Effect.Context<W>, Retried<W, Times>,
      RetryPaths<Paths<W>, Times>
    >
}

type On = "all" | keyof Outcomes
type Totals<W extends Workflow, Name extends string, O extends On> =
  Get<Paths<W>[O extends "all" ? keyof Outcomes : O], Name>["length"]

type Check<W extends Workflow, Name extends string, O extends On, Allowed extends number, Rule extends string> =
  Name extends W[typeof calls][number] | ([Allowed] extends [0] ? string : never)
    ? [Totals<W, Name, O>] extends [never] ? { error: `No completion for ${O}` }
      : [Totals<W, Name, O>] extends [Allowed] ? unknown
      : { error: `${Name} may run ${Exclude<Totals<W, Name, O>, Allowed>} times (${Rule})` }
    : { error: `Unknown operation: ${Name}` }

/** A reusable pipe step. Naming it lets consumers export rules in declarations. */
export interface Assertion<Name extends string, O extends On, Allowed extends number, Rule extends string> {
  <W extends Workflow>(self: W & Check<NoInfer<W>, Name, O, Allowed, Rule>): W
}

function assertion<Name extends string, O extends On, Allowed extends number, Rule extends string>():
  Assertion<Name, O, Allowed, Rule> {
  return self => self
}

/** Check a maximum invocation count. At runtime the assertion is identity. */
export function assertAtMost<const Name extends string, const Limit extends Bound, O extends On = "all">(
  _name: Name & Label<Name>,
  _limit: Limit & Single<Limit>,
  _options?: { on: O },
) {
  return assertion<Name, O, UpTo<Limit>, `budget: ${Limit}`>()
}

type AtLeast<N extends Bound> = Exclude<Bound, Smaller<N>>

/** Require a minimum invocation count on every selected completion. */
export function assertAtLeast<const Name extends string, const Limit extends Bound, O extends On = "all">(
  _name: Name & Label<Name>,
  _limit: Limit & Single<Limit>,
  _options?: { on: O },
) {
  return assertion<Name, O, AtLeast<Limit>, `minimum: ${Limit}`>()
}

/** Require the same count on every selected completion. */
export function assertExactly<const Name extends string, const N extends Bound, O extends On = "all">(
  _name: Name & Label<Name>,
  _count: N & Single<N>,
  _options?: { on: O },
) {
  return assertion<Name, O, N, `exactly: ${N}`>()
}

/** Require zero invocations for the selected outcomes. */
export function assertNever<const Name extends string, O extends On = "all">(
  _name: Name & Label<Name>,
  _options?: { on: O },
) {
  return assertion<Name, O, 0, "never">()
}

/** Require a count in the inclusive range from min to max. */
export function assertBetween<
  const Name extends string, const Min extends Bound, const Max extends Bound, O extends On = "all",
>(
  _name: Name & Label<Name>,
  _min: Min & Single<Min>,
  _max: Max & Single<Max> & AtLeast<Min>,
  _options?: { on: O },
) {
  return assertion<Name, O, AtLeast<Min> & UpTo<Max>, `range: ${Min}..${Max}`>()
}
