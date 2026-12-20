import { Effect, Pipeable } from "effect"

// The trace exists only in the type system. Its order is for composition,
// not a prediction of which attempts will actually run.
declare const calls: unique symbol
type Trace = readonly string[]
declare const paths: unique symbol
declare const events: unique symbol
declare const labels: unique symbol
declare const contracts: unique symbol

// Each entry holds invocation count bounds as tuple lengths. A missing
// label counts as zero. An impossible outcome is never, not an empty tuple.
type Counts = Record<string, 1[]>
type Outcomes = { success: Counts; failure: Counts }
type BroadName<N extends string> = N extends string ? {} extends Record<N, 1> ? N : never : never
type Get<C, Name> = C extends Counts ? Name extends keyof C ? C[Name] : [] : never
/** Opaque path evidence retained when a consumer exports a workflow. */
export type History<T, Names extends string = string> = {
  readonly [events]: T
  readonly [labels]: Names
}
// A structural annotation can retain history while dropping count fields.
// Every original label needs a concrete key. An index signature alone
// would also claim a count for absent labels.
type EventOf<C> = C extends History<infer T, infer Names>
  ? [BroadName<Keys<C>>] extends [never] ? [Names] extends [keyof C] ? T : unknown : unknown
  : unknown
type Invocation<Name extends string> = Record<Name, [1]> & History<Name, Name>
// Resolve reachability before comparing leaves. Keeping the never tests
// inside Leaf lets TypeScript equate a failed-only leaf with a fallible one.
type Invoke<A, Name extends string> = [A] extends [never] ? never : Invocation<Name>
type Leaf<S, F> = { success: S; failure: F }

// keyof on a union would drop labels absent from any early exit.
type Keys<C> = C extends Counts ? keyof C & string : never
// Widen an oversized count before another retry can multiply it. Validate
// rejects the resulting non-literal length even without a declared budget.
type Sum<L extends 1[], R extends 1[]> = [...L, ...R]["length"] extends Bound ? [...L, ...R] : 1[]
type Add<L extends Counts, R extends Counts, H = [EventOf<L>, EventOf<R>]> =
  [L] extends [never] ? never : [R] extends [never] ? never : {
    [K in Keys<L> | Keys<R>]: Sum<Get<L, K>, Get<R, K>>
  } & History<H, Keys<L> | Keys<R>>

type Sequence<L extends Outcomes, R extends Outcomes> =
  L extends Outcomes ? R extends Outcomes ? {
    success: Add<L["success"], R["success"]>
    failure: L["failure"] | Add<L["success"], R["failure"]>
  } : never : never

type Contract = { name: string; atMost: Bound }

/** A regular Effect carrying an upper bound on named operations in one run. */
export interface Tracked<
  A, E, R, Steps extends Trace, P extends Outcomes = Outcomes, C extends Contract = never,
> extends Effect.Effect<A, E, R> {
  readonly [contracts]: C
  readonly [paths]: P
  readonly [calls]: Steps
}

type Workflow<A = unknown, E = unknown> = Tracked<A, E, unknown, Trace, Outcomes, Contract>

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

type Paths<W extends Workflow> =
  W extends Tracked<infer A, infer E, unknown, infer T, infer P, Contract>
    // Fall back to the trace when the original counts are incomplete.
    ? unknown extends EventOf<P[keyof Outcomes]> ? FromTrace<A, E, T> : P
    : never

// If a helper widens just the trace, recover the concrete operation names
// from its count maps. Looking up a pattern against a literal key gives zero.
type Names<W extends Workflow, T extends string = W[typeof calls][number]> =
  [BroadName<T>] extends [never] ? T : Keys<Paths<W>[keyof Outcomes]>

type Smaller<N extends number> = N extends number ? Exclude<UpTo<N>, N> : never
type Maximum<N extends number> = Exclude<N, Smaller<N>>

// Preserve separate upper bounds when the caller chooses between workflows.
type Upper<P extends Outcomes, Name extends string> =
  P extends Outcomes ? Maximum<Get<P[keyof Outcomes], Name>["length"]> : never

/** Further assertions are allowed. Access .effect explicitly to run or reopen. */
class Checked<W extends Workflow> extends Pipeable.Class {
  readonly effect: W
  constructor(effect: W) {
    super()
    this.effect = effect
  }
}
export type { Checked }

type Input = Workflow | Checked<Workflow>
type Unwrap<I> = I extends Checked<infer W> ? W : I

function checked<I extends Input>(self: I): Checked<Unwrap<I>>
function checked(self: Input): Checked<Workflow> {
  return self instanceof Checked ? self : new Checked(self)
}

/** Inspect all per-operation upper bounds, e.g. Calls<typeof checkout>. */
export type Calls<I extends Input> = Bounds<Unwrap<I>>
type Bounds<W extends Workflow> = {
  [Name in Names<W>]: {} extends Record<Name, 1> ? number : Upper<Paths<W>, Name>
}

// Only guard evidence used in a proof. Success and error payloads may be any.
type IsAny<T> = 0 extends (1 & T) ? true : false
type Known<T> = IsAny<T> extends true ? never : unknown

// A union such as 0 | 2 would stop tuple recursion at the smaller number.
type Single<T, All = T> = IsAny<T> extends true ? never
  : T extends unknown ? [All] extends [T] ? T : never : never
type Label<Name extends string> = {} extends Record<Name, 1> ? never : Single<Name>

// Advance in blocks until the target is a tuple index in the next block.
type Block = [1, 1, 1, 1, 1, 1, 1, 1]
type Advance<T extends 1[], N extends number> = `${N}` extends keyof [...T, ...Block] ? [1] : Block
type Index<K> = K extends `${infer N extends number}` ? N : never
type UpTo<N extends number, T extends 1[] = []> =
  T["length"] extends N ? N | Index<keyof T> : UpTo<N, [...T, ...Advance<T, N>]>

type MaxCalls = 256
type Bound = UpTo<MaxCalls>

// Preserve short tuples for old Tracked annotations. Longer workflows only
// need the labels here. Paths retains the counts and ordering for each outcome.
type TraceLength = UpTo<64>
type Compact<T extends Trace> = T["length"] extends TraceLength ? T : T[number][]

// Numeric enum members accept arbitrary number variables. Compare identity
// with the parsed literal, since mutual assignability also accepts enums.
type LiteralCount<N extends number> =
  (<T>() => T extends N ? 1 : 2) extends (<T>() => T extends Index<`${N}`> ? 1 : 2) ? Single<N> : never
// Reject the entire options object when inference loses the literal.
type LiteralOption<K extends string, V extends number> =
  Record<K, V> & ([LiteralCount<V>] extends [never] ? never : unknown)

// A union selected before labeling stays fixed for the duration of a run.
type LeafPaths<W extends AnyEffect, Name extends string> = W extends AnyEffect
  ? Leaf<Invoke<Effect.Success<W>, Name>, Invoke<Effect.Error<W>, Name>>
  : never

/** A reusable pipe step that labels one Effect with an optional call limit. */
export type Operation<Name extends string, Limit extends Exclude<Bound, 0> = never> =
  <A, E, R, W extends Effect.Effect<A, E, R> = Effect.Effect<A, E, R>>(
    effect: W & Known<W> & { [calls]?: never },
  ) => Tracked<
    Effect.Success<W>, Effect.Error<W>, Effect.Services<W>, [Name], LeafPaths<W, Name>,
    Limit extends number ? { name: Name; atMost: Limit } : never
  >

/** Mark one execution of a leaf Effect as one invocation of this operation. */
export function operation<const Name extends string>(name: Name & Label<Name>): Operation<`${Name}`>
/** Enforce a shared per-run budget whenever this label is composed through V. */
export function operation<const Name extends string, const Limit extends Exclude<Bound, 0>>(
  name: Name & Label<Name>,
  options: LiteralOption<"atMost", Limit>,
): Operation<`${Name}`, NoInfer<Limit>>
export function operation(_name: string, _options?: { atMost: number }) {
  return (effect: AnyEffect) => effect
}

type Sequenced<
  L extends Workflow, R extends Workflow, Next extends Outcomes = Paths<R>, A = Effect.Success<R>,
> = Tracked<
  A,
  Effect.Error<L | R>,
  Effect.Services<L | R>,
  Compact<[...L[typeof calls], ...R[typeof calls]]>,
  Sequence<Paths<L>, Next>,
  (L | R)[typeof contracts]
>

export interface AndThen<R extends Workflow> {
  <L extends Workflow>(self: Compose<L, Sequenced<L, R>>): Sequenced<L, R>
}

/** Run next on success. Both sides contribute to the upper bound. */
export function andThen<R extends Workflow>(next: R & Known<Evidence<R>>): AndThen<R> {
  return <L extends Workflow>(self: Compose<L, Sequenced<L, R>>) =>
    Effect.flatMap(self, () => next) as Sequenced<L, R>
}

// A fixed finalizer follows either modeled completion. Keep alternatives
// separate across retries, just as for a preselected andThen step.
type Finalized<L extends Outcomes, R extends Outcomes> =
  L extends Outcomes ? R extends Outcomes ? {
    [K in keyof Outcomes]: Add<L[K], R["success"]>
  } : never : never

type Ensured<L extends Workflow, R extends Workflow<unknown, never>> = Tracked<
  Effect.Success<L>, Effect.Error<L>, Effect.Services<L | R>,
  Compact<[...L[typeof calls], ...R[typeof calls]]>,
  Finalized<Paths<L>, Paths<R>>,
  (L | R)[typeof contracts]
>

export interface Ensuring<R extends Workflow<unknown, never>> {
  <L extends Workflow>(self: Compose<L, Ensured<L, R>>): Ensured<L, R>
}

/** Run tracked, infallible cleanup while preserving the original result. */
export function ensuring<R extends Workflow<unknown, never>>(finalizer: R & Known<Evidence<R>>): Ensuring<R> {
  return <L extends Workflow>(self: Compose<L, Ensured<L, R>>) =>
    Effect.ensuring(self, finalizer) as Ensured<L, R>
}

type Attempts<Steps extends Trace, Times extends number, Done extends 1[] = [], Out extends Trace = []> =
  Out["length"] extends TraceLength
    ? Done["length"] extends Times ? Compact<[...Out, ...Steps]>
      : Attempts<Steps, Times, [...Done, 1], [...Out, ...Steps]>
    : Steps[number][]

type Retried<W extends Workflow, Times extends number> =
  W extends Tracked<unknown, infer E, unknown, infer Steps, Outcomes, Contract>
    ? [E] extends [never] ? Steps : Steps extends Trace ? Attempts<Steps, Times> : never
    : never

// Add failed attempts in powers of two to keep the type tree shallow.
type Pairs<T extends 1[], Half extends 1[] = []> =
  T extends [1, 1, ...infer Rest extends 1[]] ? Pairs<Rest, [...Half, 1]> : [Half, T]

// Each count reaches its extrema by repeating one failed choice. Distribute
// before doubling so an optional operation does not generate every subtotal.
type Multiply<C extends 1[], N extends 1[], Acc extends 1[] = []> =
  C extends 1[] ? N extends [] ? Acc
    : Pairs<N> extends [infer Half extends 1[], infer Extra]
      ? Multiply<Sum<C, C>, Half, Extra extends [] ? Acc : Sum<Acc, C>>
      : never
  : never

// For a pair of labels, at most two attempts introduce a first occurrence.
// Any shorter witness extends to the full retry count by repeating its last choice.
type Repeat<F extends Counts, N extends 1[]> =
  N extends [] ? History<[], never> : N extends [1] ? F : [F] extends [never] ? never : {
    [K in Keys<F>]: Multiply<Get<F, K>, N>
  } & History<[EventOf<F>, EventOf<F>], Keys<F>>

// First and last successes cover count extrema. A shorter sequence of failures
// has the same first-occurrence order if its last failure is repeated.
type RetryPaths<P extends Outcomes, Times extends number, Tried extends 1[] = []> =
  Tried["length"] extends Times ? P extends Outcomes ? {
    success: P["success"] | Add<Repeat<P["failure"], Tried>, P["success"]>
    failure: Add<Repeat<P["failure"], Tried>, P["failure"]>
  } : never : RetryPaths<P, Times, [...Tried, ...Advance<Tried, Times>]>

type RetriedWorkflow<W extends Workflow, Times extends number> = Tracked<
  Effect.Success<W>, Effect.Error<W>, Effect.Services<W>, Retried<W, Times>,
  RetryPaths<Paths<W>, Times>, W[typeof contracts]
>

// Distribute over contracts, keeping only violations. One passing rule must
// never hide another failing rule for the same label.
type Violations<W extends Workflow, C = W[typeof contracts]> =
  C extends Contract
    ? [Label<C["name"]>] extends [never] ? "Contract requires a single literal operation name"
      : `${C["name"]} may run ${Exclude<Totals<W, C["name"], "all">, UpTo<Minimum<C["atMost"]>>>} times (budget: ${Minimum<C["atMost"]>})`
    : never

// Validate actual count keys even if a helper widened the trace to string[].
type OutOfRange<W extends Workflow, Name extends string = Keys<Completions<W, "all">>> =
  Name extends string ? Totals<W, Name, "all"> extends Bound ? never : Name : never
type Validate<W extends Workflow> = [OutOfRange<W>] extends [never]
  ? [Violations<W>] extends [never] ? unknown : { error: Violations<W> }
  : { error: `${OutOfRange<W>} may exceed ${MaxCalls} calls or has an unknown count` }

// A union containing any collapses to any. Check before composition can
// replace the original metadata with a new trace or path summary.
type PathEvidence<C> = C extends Counts ? C[keyof C] : never
type Evidence<W extends Workflow> =
  | W[typeof calls][number]
  | PathEvidence<W[typeof paths][keyof Outcomes]>
  | W[typeof contracts]["name" | "atMost"]
// Infer the complete input first. Inferring through W | Checked<W> can
// select just one member of a preselected union.
type Inspectable<I extends Input> = I & Known<Evidence<Unwrap<I>>>
type Compose<L extends Workflow, Result extends Workflow, Next extends Workflow = never> =
  L & Known<Evidence<L>> & (IsAny<Evidence<Next>> extends true
    ? { error: "Expected a tracked workflow, received any" }
    : Validate<NoInfer<Result>>)

export interface Retry<Times extends Bound> {
  <W extends Workflow>(self: Compose<W, RetriedWorkflow<W, Times>>): RetriedWorkflow<W, Times>
}

/** Retry typed failures up to times additional times. Keep times a literal. */
export function retry<const Times extends Bound>({ times }: LiteralOption<"times", Times>): Retry<Times> {
  return <W extends Workflow>(self: Compose<W, RetriedWorkflow<W, Times>>) =>
    Effect.retry(self, { times }) as RetriedWorkflow<W, Times>
}

type On = "all" | keyof Outcomes
// Guard the required argument too. An optional parameter narrowed to never
// still accepts any through undefined.
type Options<O> = [options?: { on: O } | undefined]
type Selection<O> = [O] extends ["all"] ? Options<O> : [options: { on: O }]
type AssertionLabel<Name extends string, O, Args extends unknown[]> =
  Name & Label<Name> & Known<Args[0]> & ([Single<O>] extends [never] ? never : unknown)
// If an options variable can be omitted, the rule must also hold by default.
type SelectedOn<O extends On, Args extends unknown[]> = undefined extends Args[0] ? O | "all" : O
type Completions<W extends Workflow, O extends On> = Paths<W>[O extends "all" ? keyof Outcomes : O]
type MissingOutcome<W extends Workflow, O extends On> =
  O extends On ? [Completions<W, O>] extends [never] ? O : never : never
type Totals<W extends Workflow, Name extends string, O extends On> =
  Get<Completions<W, O>, Name>["length"]

type Check<W extends Workflow, Name extends string, O extends On, Allowed extends number, Rule extends string> =
  Name extends Names<W> | ([Allowed] extends [0] ? string : never)
    ? [MissingOutcome<W, O>] extends [never]
      ? [Totals<W, Name, O>] extends [Allowed] ? unknown
        : { error: `${Name} may run ${Exclude<Totals<W, Name, O>, Allowed>} times (${Rule})` }
      : { error: `No completion for ${MissingOutcome<W, O>}` }
    : { error: `Unknown operation: ${Name}` }

/** A reusable pipe step. Naming it lets consumers export rules in declarations. */
export interface Assertion<Name extends string, O extends On, Allowed extends number, Rule extends string> {
  <I extends Input>(self: Inspectable<I> & Check<Unwrap<NoInfer<I>>, Name, O, Allowed, Rule>): Checked<Unwrap<I>>
}

function assertion<Name extends string, O extends On, Allowed extends number, Rule extends string>():
  Assertion<Name, O, Allowed, Rule> {
  return checked
}

/** Check a maximum invocation count. */
export function assertAtMost<
  const Name extends string, const Limit extends Bound,
  O extends On = "all", Args extends unknown[] = Selection<O>,
>(
  _name: AssertionLabel<Name, O, Args>,
  _limit: Limit & LiteralCount<Limit>,
  ..._options: Args & Options<O>
) {
  return assertion<`${Name}`, SelectedOn<O, Args>, UpTo<Limit>, `budget: ${Limit}`>()
}

type AtLeast<N extends Bound> = Exclude<Bound, Smaller<N>>

/** Require a minimum invocation count on every selected completion. */
export function assertAtLeast<
  const Name extends string, const Limit extends Bound,
  O extends On = "all", Args extends unknown[] = Selection<O>,
>(
  _name: AssertionLabel<Name, O, Args>,
  _limit: Limit & LiteralCount<Limit>,
  ..._options: Args & Options<O>
) {
  return assertion<`${Name}`, SelectedOn<O, Args>, AtLeast<Limit>, `minimum: ${Limit}`>()
}

/** Require the same count on every selected completion. */
export function assertExactly<
  const Name extends string, const N extends Bound,
  O extends On = "all", Args extends unknown[] = Selection<O>,
>(
  _name: AssertionLabel<Name, O, Args>,
  _count: N & LiteralCount<N>,
  ..._options: Args & Options<O>
) {
  return assertion<`${Name}`, SelectedOn<O, Args>, N, `exactly: ${N}`>()
}

/** Require zero invocations for the selected outcomes. */
export function assertNever<
  const Name extends string,
  O extends On = "all", Args extends unknown[] = Selection<O>,
>(
  _name: AssertionLabel<Name, O, Args>,
  ..._options: Args & Options<O>
) {
  return assertion<`${Name}`, SelectedOn<O, Args>, 0, "never">()
}

/** Require a count in the inclusive range from min to max. */
export function assertBetween<
  const Name extends string, const Min extends Bound, const Max extends Bound,
  O extends On = "all", Args extends unknown[] = Selection<O>,
>(
  _name: AssertionLabel<Name, O, Args>,
  _min: Min & LiteralCount<Min>,
  _max: Max & LiteralCount<Max> & AtLeast<Min>,
  ..._options: Args & Options<O>
) {
  return assertion<`${Name}`, SelectedOn<O, Args>, AtLeast<Min> & UpTo<Max>, `range: ${Min}..${Max}`>()
}

// A callback can choose a different branch on each attempt. Keep both outcomes
// together so a failed choice can be followed by a different successful one.
type Dynamic<W extends Workflow> = {
  success: Paths<W>["success"]
  failure: Paths<W>["failure"]
}

type FlatMapped<L extends Workflow, R extends Workflow> = Sequenced<L, R, Dynamic<R>>

// Infer inline callbacks from pipe. Without an upstream type, defer checking
// to the second overload, which infers the workflow when the step is applied.
type Inline<L, Handler> = Workflow extends L ? never : Handler

type MapPaths<P extends Outcomes, B> = P extends Outcomes
  ? [B] extends [never] ? { success: never; failure: P["failure"] } : P
  : never

type Mapped<W extends Workflow, B> = Tracked<
  B, Effect.Error<W>, Effect.Services<W>, W[typeof calls],
  MapPaths<Paths<W>, B>, W[typeof contracts]
>

export interface MapStep<A, B> {
  <W extends Workflow<A>>(self: W & Known<Evidence<W>>): Mapped<W, B>
}

/** Transform the successful value without adding an invocation. */
export function map<W extends Workflow, B>(f: Inline<W, (value: Effect.Success<W>) => B>):
  (self: W & Known<Evidence<W>>) => Mapped<W, B>
export function map<A, B>(f: (value: A) => B): MapStep<A, B>
export function map<A, B>(f: (value: A) => B): unknown {
  return (self: Effect.Effect<A, unknown, unknown>) => Effect.map(self, f)
}

type Tapped<L extends Workflow, R extends Workflow> = Sequenced<L, R, Dynamic<R>, Effect.Success<L>>

export interface Tap<A, R extends Workflow> {
  <L extends Workflow<A>>(self: Compose<L, Tapped<L, R>, R>): Tapped<L, R>
}

/** Run a tracked step on success and pass the original value through. */
export function tap<L extends Workflow, R extends Workflow>(next: Inline<L, (value: Effect.Success<L>) => R>):
  (self: Compose<L, Tapped<L, R>, R>) => Tapped<L, R>
export function tap<A, R extends Workflow>(next: (value: A) => R): Tap<A, R>
export function tap<A>(next: (value: A) => Workflow): unknown {
  return (self: Effect.Effect<A, unknown, unknown>) => Effect.tap(self, next)
}

export interface FlatMap<A, R extends Workflow> {
  <L extends Workflow<A>>(self: Compose<L, FlatMapped<L, R>, R>): FlatMapped<L, R>
}

/** Build the next tracked step from the previous success. */
export function flatMap<L extends Workflow, R extends Workflow>(next: Inline<L, (value: Effect.Success<L>) => R>):
  (self: Compose<L, FlatMapped<L, R>, R>) => FlatMapped<L, R>
export function flatMap<A, R extends Workflow>(next: (value: A) => R): FlatMap<A, R>
export function flatMap<A>(next: (value: A) => Workflow): unknown {
  return (self: Effect.Effect<A, unknown, unknown>) => Effect.flatMap(self, next)
}

type Recover<L extends Outcomes, R extends Outcomes> =
  L extends Outcomes ? {
    success: L["success"] | Add<L["failure"], R["success"]>
    failure: Add<L["failure"], R["failure"]>
  } : never

type Recovered<L extends Workflow, R extends Workflow> = Tracked<
  Effect.Success<L | R>,
  Effect.Error<R>,
  Effect.Services<L | R>,
  Compact<[...L[typeof calls], ...R[typeof calls]]>,
  Recover<Paths<L>, Dynamic<R>>,
  (L | R)[typeof contracts]
>

export interface Catch<E, R extends Workflow> {
  <L extends Workflow<unknown, E>>(self: Compose<L, Recovered<L, R>, R>): Recovered<L, R>
}

/** Handle a typed failure, preserving calls made before recovery. */
function recover<L extends Workflow, R extends Workflow>(handler: Inline<L, (error: Effect.Error<L>) => R>):
  (self: Compose<L, Recovered<L, R>, R>) => Recovered<L, R>
function recover<E, R extends Workflow>(handler: (error: E) => R): Catch<E, R>
function recover<E>(handler: (error: E) => Workflow): unknown {
  return (self: Effect.Effect<unknown, E, unknown>) => Effect.catch(self, handler)
}
export { recover as catch }

type Match<L extends Outcomes, S extends Outcomes, F extends Outcomes> =
  L extends Outcomes ? {
    [K in keyof Outcomes]: Add<L["success"], S[K]> | Add<L["failure"], F[K]>
  } : never

type Handlers<A, E, S, F> = { onSuccess: (value: A) => S; onFailure: (error: E) => F }
type Matched<L extends Workflow, S extends Workflow, F extends Workflow> = Tracked<
  Effect.Success<S | F>,
  Effect.Error<S | F>,
  Effect.Services<L | S | F>,
  Compact<[...L[typeof calls], ...(S | F)[typeof calls]]>,
  Match<Paths<L>, Dynamic<S>, Dynamic<F>>,
  (L | S | F)[typeof contracts]
>

export interface MatchEffect<A, E, S extends Workflow, F extends Workflow> {
  <L extends Workflow<A, E>>(self: Compose<L, Matched<L, S, F>, S | F>): Matched<L, S, F>
}

/** Select exactly one handler from the upstream outcome. */
export function matchEffect<L extends Workflow, S extends Workflow, F extends Workflow>(
  handlers: Inline<L, Handlers<Effect.Success<L>, Effect.Error<L>, S, F>>,
): (self: Compose<L, Matched<L, S, F>, S | F>) => Matched<L, S, F>
export function matchEffect<A, E, S extends Workflow, F extends Workflow>(
  handlers: Handlers<A, E, S, F>,
): MatchEffect<A, E, S, F>
export function matchEffect<A, E>(handlers: Handlers<A, E, Workflow, Workflow>): unknown {
  return (self: Effect.Effect<A, E, unknown>) => Effect.matchEffect(self, handlers)
}

// Project the event tree onto two labels only when a relation is checked.
// Keep just the first occurrence of each. There are five possible summaries,
// regardless of how many distinct paths or attempts the workflow contains.
type Word = "" | "a" | "b" | "ab" | "ba"
type Join<L, R> = L extends "" ? R
  : L extends "a" ? R extends "" | "a" ? L : "ab"
  : L extends "b" ? R extends "" | "b" ? L : "ba"
  : L

type Words<T, A, B> = T extends [infer L, infer R] ? Join<Words<L, A, B>, Words<R, A, B>>
  : T extends [] ? ""
  : T extends string ? {} extends Record<T, 1> ? Word : T extends A ? "a" : T extends B ? "b" : ""
  : Word

type Relation<W extends Workflow, A, B, O extends On, Forbidden> =
  [A | B] extends [Names<W>]
    ? [MissingOutcome<W, O>] extends [never]
      ? [Extract<Words<EventOf<Completions<W, O>>, A, B>, Forbidden>] extends [never]
        ? unknown : { error: "Operation relation can be violated" }
      : { error: `No completion for ${MissingOutcome<W, O>}` }
    : { error: "Unknown operation" }

export interface RelationAssertion<A extends string, B extends string, O extends On, Forbidden extends Word> {
  <I extends Input>(self: Inspectable<I> & Relation<Unwrap<NoInfer<I>>, A, B, O, Forbidden>): Checked<Unwrap<I>>
}

function relation<Forbidden extends Word>() {
  return <
    const A extends string, const B extends string,
    O extends On = "all", Args extends unknown[] = Selection<O>,
  >(
    _first: AssertionLabel<A, O, Args>,
    _second: B & Label<B> & Exclude<`${B}`, `${A}`>,
    ..._options: Args & Options<O>
  ): RelationAssertion<`${A}`, `${B}`, SelectedOn<O, Args>, Forbidden> => checked
}

type ForbiddenPairs = {
  before: "b" | "ba"
  implies: "a"
  exclusive: "ab" | "ba"
}

/** Every invocation of second must have an earlier invocation of first. */
export const assertBefore = relation<ForbiddenPairs["before"]>()

/** If first runs, second must run on the same path, in either order. */
export const assertImplies = relation<ForbiddenPairs["implies"]>()

/** The two operations must never both run on a single selected path. */
export const assertExclusive = relation<ForbiddenPairs["exclusive"]>()

type AnyEffect = Effect.Effect<unknown, unknown, unknown>

// Collect extrema across all selected paths, including zero on a skipped branch.
type Larger<N extends number> = N extends number ? Exclude<Bound, UpTo<N>> : never
type Minimum<N extends number> = Exclude<N, Larger<N>>

// Ask the same proof used by each explicit assertion for every other label.
type Related<W extends Workflow, A extends string, O extends On, Forbidden, B = Exclude<Names<W>, A>> =
  [Totals<W, A, O>] extends [0] ? never
  : B extends string ? [Totals<W, B, O>] extends [0] ? never
    : unknown extends Relation<W, A, B, O, Forbidden> ? B : never
  : never

type Operations<W extends Workflow, O extends On> =
  number extends Totals<W, Names<W>, "all"> ? unknown
  : string extends Names<W> ? unknown
  : {
    [Name in Names<W>]: {
      min: Minimum<Totals<W, Name, O>>
      max: Maximum<Totals<W, Name, O>>
      before: Related<W, Name, O, ForbiddenPairs["before"]>
      implies: Related<W, Name, O, ForbiddenPairs["implies"]>
      exclusive: Related<W, Name, O, ForbiddenPairs["exclusive"]>
    }
  }

type Outcome<W extends AnyEffect, K extends keyof Outcomes> =
  W extends Workflow ? [Paths<W>[K]] extends [never] ? never : K
  : [K extends "success" ? Effect.Success<W> : Effect.Error<W>] extends [never] ? never : K

/** Inspect the facts preserved by a workflow's static type without running it. */
export type Infer<I extends AnyEffect | Checked<Workflow>, O extends On = "all"> =
  [Unwrap<I>] extends [infer W extends AnyEffect] ? Report<W, O> : never

type Report<W extends AnyEffect, O extends On, Possible = Outcome<W, "success"> | Outcome<W, "failure">> = {
  success: Effect.Success<W>
  error: Effect.Error<W>
  services: Effect.Services<W>
  outcomes: Possible
  operations: [Extract<Possible, O extends "all" ? keyof Outcomes : O>] extends [never] ? never
    : [W] extends [Workflow] ? Operations<W, O> : unknown
}

type Rule<Target extends string = string> = {
  on?: On
  atMost?: Bound
  atLeast?: Bound
  exactly?: Bound
  never?: true
} & Partial<Record<keyof ForbiddenPairs, Target>>

// A passing check returns unknown. Keep only error messages so combining
// independent requirements cannot hide a failed check.
type Failure<T> = T extends { error: infer Message } ? Message : never
type Selected<R> = R extends { on: infer O extends On } ? O : "all"

type CountError<W extends Workflow, Name extends string, O extends On, K extends string, V extends Bound> =
  [LiteralCount<V>] extends [never] ? "Expected a plain numeric literal"
  : Failure<Check<W, Name, O,
    K extends "atMost" ? UpTo<V> : K extends "atLeast" ? AtLeast<V> : V,
    `${K}: ${V}`
  >>

type FieldError<W extends Workflow, Name extends string, O extends On, K, V> =
  K extends keyof Rule
    ? [V] extends [Single<V> & Required<Rule>[K]]
      ? K extends keyof ForbiddenPairs
        ? `${V & string}` extends Name ? "A relation requires distinct operations"
          : Failure<Relation<W, Name, `${V & string}`, O, ForbiddenPairs[K]>>
        : K extends "never" ? Failure<Check<W, Name, O, 0, "never">>
        : V extends Bound ? CountError<W, Name, O, K, V> : never
      : "Rule values must be single literals"
    : "Unknown verification rule"

type RuleErrors<W extends Workflow, Name extends string, R extends Rule> =
  IsAny<R["on"]> extends true ? "Outcome cannot be any"
  : R extends Rule ? Exclude<keyof R, "on"> extends never ? `Missing rule for ${Name}`
    : { [K in keyof R]-?: FieldError<W, Name, Selected<R>, K, R[K]> }[keyof R]
  : never

type Errors<W extends Workflow, Rules extends Record<string, Rule>> =
  Rules extends Record<string, Rule> ? [keyof Rules] extends [never] ? "Missing verification rules"
    : {
      [N in keyof Rules]-?: N extends Names<W>
        ? RuleErrors<W, `${N}`, Rules[N]>
        : N extends string ? `Unknown operation: ${N}` : "Operation names must be strings"
    }[keyof Rules]
  : never

type VerifyInput<I extends Input, Rules extends Record<string, Rule>> = Inspectable<I> & (
  [Errors<Unwrap<NoInfer<I>>, Rules>] extends [never] ? unknown : { error: Errors<Unwrap<NoInfer<I>>, Rules> }
)

export interface Verification<Rules extends Record<string, Rule>> {
  <I extends Input>(self: VerifyInput<I, Rules>): Checked<Unwrap<I>>
}

type Suggestions<Names extends string> = {
  [Name in Names]?: Rule<Exclude<Names, Name>>
}

/** Verify every named requirement for one run of a tracked workflow. */
export function verify<I extends Input, const Rules extends Record<string, Rule>>(
  rules: Inline<I, Rules & Known<Rules> & Suggestions<Names<Unwrap<I>>>>,
): (self: VerifyInput<I, Rules>) => Checked<Unwrap<I>>
export function verify<const Rules extends Record<string, Rule>>(rules: Rules & Known<Rules>): Verification<Rules>
export function verify(_rules: Record<string, Rule>) {
  return checked
}
