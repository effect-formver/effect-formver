import { Effect, Pipeable } from "effect"

// The trace exists only in the type system. Its order is for composition,
// not a prediction of which attempts will actually run.
declare const calls: unique symbol
type Trace = readonly string[]
declare const paths: unique symbol
declare const events: unique symbol
declare const contracts: unique symbol

// Each entry holds invocation count bounds as tuple lengths. A missing
// label counts as zero. An impossible outcome is never, not an empty tuple.
type Counts = Record<string, 1[]>
type Outcomes = { success: Counts; failure: Counts }
type Get<C, Name> = C extends Counts ? Name extends keyof C ? C[Name] : [] : never
/** Opaque path evidence retained when a consumer exports a workflow. */
export type History<T> = { readonly [events]: T }
type EventOf<C> = C extends History<infer T> ? T : unknown
type Invocation<Name extends string> = Record<Name, [1]> & History<Name>
type Leaf<A, E, Name extends string> = {
  success: [A] extends [never] ? never : Invocation<Name>
  failure: [E] extends [never] ? never : Invocation<Name>
}

// keyof on a union would drop labels absent from any early exit.
type Keys<C> = C extends Counts ? keyof C & string : never
// Widen an oversized count before another retry can multiply it. Validate
// rejects the resulting non-literal length even without a declared budget.
type Sum<L extends 1[], R extends 1[]> = [...L, ...R]["length"] extends Bound ? [...L, ...R] : 1[]
type Add<L extends Counts, R extends Counts, H = [EventOf<L>, EventOf<R>]> =
  [L] extends [never] ? never : [R] extends [never] ? never : {
    [K in Keys<L> | Keys<R>]: Sum<Get<L, K>, Get<R, K>>
  } & History<H>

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

type FromTrace<A, E, T extends Trace> = T extends Trace ? {
  success: [A] extends [never] ? never : { [K in T[number]]: [] | Count<T, K> }
  failure: [E] extends [never] ? never : { [K in T[number]]: [] | Count<T, K> }
} : never

type Paths<W extends Workflow> =
  W extends Tracked<infer A, infer E, unknown, infer T, infer P, Contract>
    ? Outcomes extends P ? FromTrace<A, E, T> : P
    : never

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

function checked<W extends Workflow>(self: W | Checked<W>): Checked<W> {
  return self instanceof Checked ? self : new Checked(self)
}

/** Inspect all per-operation upper bounds, e.g. Calls<typeof checkout>. */
export type Calls<I extends Input> = Bounds<Unwrap<I>>
type Bounds<W extends Workflow> = {
  [Name in W[typeof calls][number]]: Upper<Paths<W>, Name>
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

// Reject the entire options object when inference loses the literal.
type LiteralOption<K extends string, V> = Record<K, V> & ([Single<V>] extends [never] ? never : unknown)

/** A reusable pipe step that labels one Effect with an optional call limit. */
export type Operation<Name extends string, Limit extends Exclude<Bound, 0> = never> =
  <A, E, R, W extends AnyEffect = Effect.Effect<A, E, R>>(
    effect: W & Known<W> & Effect.Effect<A, E, R> & { [calls]?: never },
  ) => Tracked<A, E, R, [Name], Leaf<A, E, Name>, Limit extends number ? { name: Name; atMost: Limit } : never>

/** Mark one execution of a leaf Effect as one invocation of this operation. */
export function operation<const Name extends string>(name: Name & Label<Name>): Operation<Name>
/** Enforce a shared per-run budget whenever this label is composed through V. */
export function operation<const Name extends string, const Limit extends Exclude<Bound, 0>>(
  name: Name & Label<Name>,
  options: LiteralOption<"atMost", Limit>,
): Operation<Name, NoInfer<Limit>>
export function operation(_name: string, _options?: { atMost: number }) {
  return (effect: AnyEffect) => effect
}

type Sequenced<L extends Workflow, R extends Workflow, Next extends Outcomes = Paths<R>> = Tracked<
  Effect.Success<R>,
  Effect.Error<L | R>,
  Effect.Services<L | R>,
  Compact<[...L[typeof calls], ...R[typeof calls]]>,
  Sequence<Paths<L>, Next>,
  (L | R)[typeof contracts]
>

/** Run next on success. Both sides contribute to the upper bound. */
export function andThen<R extends Workflow>(next: R & Known<Evidence<R>>) {
  return <L extends Workflow>(self: Compose<L, Sequenced<L, R>>) =>
    Effect.flatMap(self, () => next) as Sequenced<L, R>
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
  N extends [] ? History<[]> : N extends [1] ? F : [F] extends [never] ? never : {
    [K in Keys<F>]: Multiply<Get<F, K>, N>
  } & History<[EventOf<F>, EventOf<F>]>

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
      : `${C["name"]} may run ${Exclude<Totals<W, C["name"], "all">, UpTo<C["atMost"]>>} times (budget: ${C["atMost"]})`
    : never

type OutOfRange<W extends Workflow, Name extends string = W[typeof calls][number]> =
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
type Inspectable<W extends Workflow> = (W | Checked<W>) & Known<Evidence<W>>
type Compose<L extends Workflow, Result extends Workflow, Next extends Workflow = never> =
  L & Known<Evidence<L>> & (IsAny<Evidence<Next>> extends true
    ? { error: "Expected a tracked workflow, received any" }
    : Validate<NoInfer<Result>>)

/** Retry typed failures up to times additional times. Keep times a literal. */
export function retry<const Times extends Bound>({ times }: LiteralOption<"times", Times>) {
  return <W extends Workflow>(self: Compose<W, RetriedWorkflow<W, Times>>) =>
    Effect.retry(self, { times }) as RetriedWorkflow<W, Times>
}

type On = "all" | keyof Outcomes
// Guard the required argument too. An optional parameter narrowed to never
// still accepts any through undefined.
type AssertionLabel<Name extends string, O, Options> = Name & Label<Name> & Known<O | Options>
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
  <W extends Workflow>(self: Inspectable<W> & Check<NoInfer<W>, Name, O, Allowed, Rule>): Checked<W>
}

function assertion<Name extends string, O extends On, Allowed extends number, Rule extends string>():
  Assertion<Name, O, Allowed, Rule> {
  return checked
}

/** Check a maximum invocation count. */
export function assertAtMost<const Name extends string, const Limit extends Bound, O extends On = "all", Options = unknown>(
  _name: AssertionLabel<Name, O, Options>,
  _limit: Limit & Single<Limit>,
  _options?: Options & { on: O },
) {
  return assertion<Name, O, UpTo<Limit>, `budget: ${Limit}`>()
}

type AtLeast<N extends Bound> = Exclude<Bound, Smaller<N>>

/** Require a minimum invocation count on every selected completion. */
export function assertAtLeast<const Name extends string, const Limit extends Bound, O extends On = "all", Options = unknown>(
  _name: AssertionLabel<Name, O, Options>,
  _limit: Limit & Single<Limit>,
  _options?: Options & { on: O },
) {
  return assertion<Name, O, AtLeast<Limit>, `minimum: ${Limit}`>()
}

/** Require the same count on every selected completion. */
export function assertExactly<const Name extends string, const N extends Bound, O extends On = "all", Options = unknown>(
  _name: AssertionLabel<Name, O, Options>,
  _count: N & Single<N>,
  _options?: Options & { on: O },
) {
  return assertion<Name, O, N, `exactly: ${N}`>()
}

/** Require zero invocations for the selected outcomes. */
export function assertNever<const Name extends string, O extends On = "all", Options = unknown>(
  _name: AssertionLabel<Name, O, Options>,
  _options?: Options & { on: O },
) {
  return assertion<Name, O, 0, "never">()
}

/** Require a count in the inclusive range from min to max. */
export function assertBetween<
  const Name extends string, const Min extends Bound, const Max extends Bound, O extends On = "all", Options = unknown,
>(
  _name: AssertionLabel<Name, O, Options>,
  _min: Min & Single<Min>,
  _max: Max & Single<Max> & AtLeast<Min>,
  _options?: Options & { on: O },
) {
  return assertion<Name, O, AtLeast<Min> & UpTo<Max>, `range: ${Min}..${Max}`>()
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

/** Build the next tracked step from the previous success. */
export function flatMap<L extends Workflow, R extends Workflow>(next: Inline<L, (value: Effect.Success<L>) => R>):
  (self: Compose<L, FlatMapped<L, R>, R>) => FlatMapped<L, R>
export function flatMap<A, R extends Workflow>(next: (value: A) => R):
  <L extends Workflow<A>>(self: Compose<L, FlatMapped<L, R>, R>) => FlatMapped<L, R>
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

/** Handle a typed failure, preserving calls made before recovery. */
function recover<L extends Workflow, R extends Workflow>(handler: Inline<L, (error: Effect.Error<L>) => R>):
  (self: Compose<L, Recovered<L, R>, R>) => Recovered<L, R>
function recover<E, R extends Workflow>(handler: (error: E) => R):
  <L extends Workflow<unknown, E>>(self: Compose<L, Recovered<L, R>, R>) => Recovered<L, R>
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

/** Select exactly one handler from the upstream outcome. */
export function matchEffect<L extends Workflow, S extends Workflow, F extends Workflow>(
  handlers: Inline<L, Handlers<Effect.Success<L>, Effect.Error<L>, S, F>>,
): (self: Compose<L, Matched<L, S, F>, S | F>) => Matched<L, S, F>
export function matchEffect<A, E, S extends Workflow, F extends Workflow>(
  handlers: Handlers<A, E, S, F>,
): <L extends Workflow<A, E>>(self: Compose<L, Matched<L, S, F>, S | F>) => Matched<L, S, F>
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
  : T extends string ? T extends A ? "a" : T extends B ? "b" : ""
  : Word

type Relation<W extends Workflow, A, B, O extends On, Forbidden> =
  [A | B] extends [W[typeof calls][number]]
    ? [Paths<W>[O extends "all" ? keyof Outcomes : O]] extends [never]
      ? { error: `No completion for ${O}` }
      : [Extract<Words<EventOf<Paths<W>[O extends "all" ? keyof Outcomes : O]>, A, B>, Forbidden>] extends [never]
        ? unknown : { error: "Operation relation can be violated" }
    : { error: "Unknown operation" }

export interface RelationAssertion<A extends string, B extends string, O extends On, Forbidden extends Word> {
  <W extends Workflow>(self: Inspectable<W> & Relation<NoInfer<W>, A, B, O, Forbidden>): Checked<W>
}

function relation<Forbidden extends Word>() {
  return <const A extends string, const B extends string, O extends On = "all", Options = unknown>(
    _first: AssertionLabel<A, O, Options>,
    _second: B & Label<B> & Exclude<B, A>,
    _options?: Options & { on: O },
  ): RelationAssertion<A, B, O, Forbidden> => checked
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
type Related<W extends Workflow, A extends string, O extends On, Forbidden, B = Exclude<W[typeof calls][number], A>> =
  [Totals<W, A, O>] extends [0] ? never
  : B extends string ? [Totals<W, B, O>] extends [0] ? never
    : unknown extends Relation<W, A, B, O, Forbidden> ? B : never
  : never

type Operations<W extends Workflow, O extends On> =
  number extends Totals<W, W[typeof calls][number], "all"> ? unknown
  : string extends W[typeof calls][number] ? unknown
  : {
    [Name in W[typeof calls][number]]: {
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

type FieldError<W extends Workflow, Name extends string, O extends On, K, V> =
  K extends keyof Rule
    ? [V] extends [Single<V> & Required<Rule>[K]]
      ? K extends keyof ForbiddenPairs
        ? V extends Name ? "A relation requires distinct operations"
          : Failure<Relation<W, Name, V, O, ForbiddenPairs[K]>>
        : K extends "never" ? Failure<Check<W, Name, O, 0, "never">>
        : V extends Bound ? Failure<Check<W, Name, O,
          K extends "atMost" ? UpTo<V> : K extends "atLeast" ? AtLeast<V> : V,
          `${K & string}: ${V}`
        >> : never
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
      [N in keyof Rules]-?: N extends W[typeof calls][number]
        ? RuleErrors<W, N, Rules[N]>
        : N extends string ? `Unknown operation: ${N}` : "Operation names must be strings"
    }[keyof Rules]
  : never

type VerifyInput<W extends Workflow, Rules extends Record<string, Rule>> = Inspectable<W> & (
  [Errors<NoInfer<W>, Rules>] extends [never] ? unknown : { error: Errors<NoInfer<W>, Rules> }
)

export interface Verification<Rules extends Record<string, Rule>> {
  <W extends Workflow>(self: VerifyInput<W, Rules>): Checked<W>
}

type Suggestions<Names extends string> = {
  [Name in Names]?: Rule<Exclude<Names, Name>>
}

/** Verify every named requirement for one run of a tracked workflow. */
export function verify<W extends Workflow, const Rules extends Record<string, Rule>>(
  rules: Inline<W, Rules & Known<Rules> & Suggestions<W[typeof calls][number]>>,
): (self: VerifyInput<W, Rules>) => Checked<W>
export function verify<const Rules extends Record<string, Rule>>(rules: Rules & Known<Rules>): Verification<Rules>
export function verify(_rules: Record<string, Rule>) {
  return checked
}
