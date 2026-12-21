import { Pipeable } from "effect"
import type { Compare, MaxSafeInteger } from "#formver/internal/arithmetic"
import type {
  Check, ForbiddenPairs, IsAny, Known, Label, LiteralCount, On, Range, Relation, Rule, Single, Word,
} from "#formver/internal/checks"
import type { Evidence, Inline, Names, Workflow } from "#formver/internal/model"

/** Further assertions are allowed. Access .effect explicitly to run or reopen. */
class Checked<W extends Workflow> extends Pipeable.Class {
  readonly effect: W
  constructor(effect: W) {
    super()
    this.effect = effect
  }
}
export type { Checked }

export type Input = Workflow | Checked<Workflow>
export type Unwrap<I> = I extends Checked<infer W> ? W : I

function checked<I extends Input>(self: I): Checked<Unwrap<I>>
function checked(self: Input): Checked<Workflow> {
  return self instanceof Checked ? self : new Checked(self)
}

// Infer the complete input first. Inferring through W | Checked<W> can
// select just one member of a preselected union.
type Inspectable<I extends Input> = I & Known<Evidence<Unwrap<I>>>
// Unwrap each member before stopping inference. A choice between a checked
// and an open workflow must still expose both sets of possible completions.
type Inspected<I extends Input> = NoInfer<Unwrap<I>>

// A passing check returns unknown. Keep only error messages so combining
// independent requirements cannot hide a failed check.
type Failure<T> = T extends { error: infer Message } ? Message : never
type Selected<R> = R extends { on: infer O extends On } ? O : "all"

type CountError<W extends Workflow, Name extends string, O extends On, K extends string, V extends number> =
  [LiteralCount<V>] extends [never] ? "Expected a plain numeric literal"
  : Failure<Check<W, Name, O,
    K extends "atMost" ? [0, V] : K extends "atLeast" ? [V, MaxSafeInteger] : V,
    `${K}: ${V}`
  >>

type FieldError<W extends Workflow, Name extends string, O extends On, K, V> =
  K extends keyof Rule
    ? [V] extends [Single<V> & Required<Rule>[K]]
      ? K extends keyof ForbiddenPairs
        // oxlint-disable-next-line typescript/no-unnecessary-template-expression -- normalizes string enum members to literal strings
        ? `${V & string}` extends Name ? "A relation requires distinct operations"
          // oxlint-disable-next-line typescript/no-unnecessary-template-expression -- normalizes string enum members to literal strings
          : Failure<Relation<W, Name, `${V & string}`, O, ForbiddenPairs[K]>>
        : K extends "never" ? Failure<Check<W, Name, O, 0, "never">>
        : V extends number ? CountError<W, Name, O, K, V> : never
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
  [Errors<Inspected<I>, Rules>] extends [never] ? unknown : { error: Errors<Inspected<I>, Rules> }
)

export interface Verification<Rules extends Record<string, Rule>> {
  <I extends Input>(self: VerifyInput<I, Rules>): Checked<Unwrap<I>>
}

type Suggestions<OpNames extends string> = {
  [Name in OpNames]?: Rule<Exclude<OpNames, Name>>
}

/** Verify every named requirement for one run of a tracked workflow. */
export function verify<I extends Input, const Rules extends Record<string, Rule>>(
  rules: Inline<I, Rules & Known<Rules> & Suggestions<Names<Unwrap<I>>>>,
): (self: VerifyInput<I, Rules>) => Checked<Unwrap<I>>
export function verify<const Rules extends Record<string, Rule>>(rules: Rules & Known<Rules>): Verification<Rules>
export function verify(_rules: Record<string, Rule>) {
  return checked
}

// Guard the required argument too. An optional parameter narrowed to never
// still accepts any through undefined.
type Options<O> = [options?: { on: O } | undefined]
type Selection<O> = [O] extends ["all"] ? Options<O> : [options: { on: O }]
type AssertionLabel<Name extends string, O, Args extends unknown[]> =
  Name & Label<Name> & Known<Args[0]> & ([Single<O>] extends [never] ? never : unknown)
// If an options variable can be omitted, the rule must also hold by default.
type SelectedOn<O extends On, Args extends unknown[]> = undefined extends Args[0] ? O | "all" : O

/** A reusable pipe step. Naming it lets consumers export rules in declarations. */
export interface Assertion<Name extends string, O extends On, Allowed extends number | Range, Description extends string> {
  <I extends Input>(self: Inspectable<I> & Check<Inspected<I>, Name, O, Allowed, Description>): Checked<Unwrap<I>>
}

function assertion<Name extends string, O extends On, Allowed extends number | Range, Description extends string>():
  Assertion<Name, O, Allowed, Description> {
  return checked
}

/** Check a maximum invocation count. */
export function assertAtMost<
  const Name extends string, const Limit extends number,
  O extends On = "all", Args extends unknown[] = Selection<O>,
>(
  _name: AssertionLabel<Name, O, Args>,
  _limit: Limit & LiteralCount<Limit>,
  ..._options: Args & Options<O>
) {
  return assertion<`${Name}`, SelectedOn<O, Args>, [0, Limit], `budget: ${Limit}`>()
}

/** Require a minimum invocation count on every selected completion. */
export function assertAtLeast<
  const Name extends string, const Limit extends number,
  O extends On = "all", Args extends unknown[] = Selection<O>,
>(
  _name: AssertionLabel<Name, O, Args>,
  _limit: Limit & LiteralCount<Limit>,
  ..._options: Args & Options<O>
) {
  return assertion<`${Name}`, SelectedOn<O, Args>, [Limit, MaxSafeInteger], `minimum: ${Limit}`>()
}

/** Require the same count on every selected completion. */
export function assertExactly<
  const Name extends string, const N extends number,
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
  const Name extends string, const Min extends number, const Max extends number,
  O extends On = "all", Args extends unknown[] = Selection<O>,
>(
  _name: AssertionLabel<Name, O, Args>,
  _min: Min & LiteralCount<Min>,
  _max: Max & LiteralCount<Max> & (Compare<Min, Max> extends 1 ? never : unknown),
  ..._options: Args & Options<O>
) {
  return assertion<`${Name}`, SelectedOn<O, Args>, [Min, Max], `range: ${Min}..${Max}`>()
}

export interface RelationAssertion<A extends string, B extends string, O extends On, Forbidden extends Word> {
  <I extends Input>(self: Inspectable<I> & Relation<Inspected<I>, A, B, O, Forbidden>): Checked<Unwrap<I>>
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

/** Every invocation of second must have an earlier invocation of first. */
export const assertBefore = relation<ForbiddenPairs["before"]>()

/** If first runs, second must run on the same path, in either order. */
export const assertImplies = relation<ForbiddenPairs["implies"]>()

/** The two operations must never both run on a single selected path. */
export const assertExclusive = relation<ForbiddenPairs["exclusive"]>()
