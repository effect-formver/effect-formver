import { Effect } from "effect"

// The trace exists only in the type system. Its order is for composition,
// not a prediction of which attempts will actually run.
declare const calls: unique symbol
type Trace = readonly string[]

/** A regular Effect carrying an upper bound on named operations in one run. */
export interface Tracked<A, E, R, Steps extends Trace> extends Effect.Effect<A, E, R> {
  readonly [calls]: Steps
}

type Workflow = Tracked<unknown, unknown, unknown, Trace>

type Count<Steps, Name, Acc extends 1[] = []> =
  Steps extends readonly [infer Head, ...infer Tail]
    ? Count<Tail, Name, Name extends Head ? [...Acc, 1] : Acc>
    : Steps extends readonly [] ? Acc["length"] : number

/** Inspect all per-operation upper bounds, e.g. Calls<typeof checkout>. */
export type Calls<W extends Workflow> = {
  [Name in W[typeof calls][number]]: Count<W[typeof calls], Name>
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
    effect as Effect.Effect<A, E, R> as Tracked<A, E, R, [Name]>
}

/** Run next on success. Both sides contribute to the upper bound. */
export function andThen<Right extends Workflow>(next: Right) {
  return <Left extends Workflow>(
    self: Left & Bounded<[...Left[typeof calls], ...Right[typeof calls]]>,
  ) => Effect.flatMap(self, () => next) as Tracked<
    Effect.Effect.Success<Right>,
    Effect.Effect.Error<Left | Right>,
    Effect.Effect.Context<Left | Right>,
    [...Left[typeof calls], ...Right[typeof calls]]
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

/** Retry typed failures up to times additional times. Keep times a literal. */
export function retry<const Times extends Bound>({ times }: { times: Times & Single<Times> }) {
  return <W extends Workflow>(self: W & Bounded<Retried<W, Times>>) =>
    Effect.retry(self, { times }) as Tracked<
      Effect.Effect.Success<W>, Effect.Effect.Error<W>, Effect.Effect.Context<W>, Retried<W, Times>
    >
}

type Check<W extends Workflow, Name extends string, Limit extends number> =
  [Name] extends [W[typeof calls][number]]
    ? Exclude<Count<W[typeof calls], Name>, UpTo<Limit>> extends infer OverBudget extends number
      ? [OverBudget] extends [never] ? unknown
        : { error: `${Name} may run ${OverBudget} times (budget: ${Limit})` }
      : never
    : { error: `Unknown operation: ${Name}` }

/** Check the composed workflow at compile time. At runtime this is identity. */
export function assertAtMost<const Name extends string, const Limit extends Bound>(
  _name: Name & Label<Name>,
  _limit: Limit & Single<Limit>,
) {
  return <W extends Workflow>(self: W & Check<NoInfer<W>, Name, Limit>): W => self
}
