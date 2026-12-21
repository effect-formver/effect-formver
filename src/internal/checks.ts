import type { Types } from "effect"
import type { Compare, Minimum, Safe } from "#formver/internal/arithmetic"
import type {
  Contract, Contracts, EventOf, Evidence, Get, Index, Keys, Names, Outcomes, Paths, Workflow,
} from "#formver/internal/model"

// Only guard evidence used in a proof. Success and error payloads may be any.
export type IsAny<T> = 0 extends (1 & T) ? true : false
export type Known<T> = IsAny<T> extends true ? never : unknown

// An assertion or retry policy must specify one concrete value.
export type Single<T, All = T> = IsAny<T> extends true ? never
  : T extends unknown ? [All] extends [T] ? T : never : never
export type Label<Name extends string> = {} extends Record<Name, 1> ? never : Single<Name>

// Numeric enum members accept arbitrary number variables. Compare identity
// with the parsed literal, since mutual assignability also accepts enums.
export type LiteralCount<N extends number> =
  Types.EqualsWith<N, Index<`${N}`>, Safe<Single<N>>, never>
// Reject the entire options object when inference loses the literal.
export type LiteralOption<K extends "atMost" | "times", V extends number> =
  Record<K, V> & ([LiteralCount<V>] extends [never] ? never : [K, V] extends ["atMost", 0] ? never : unknown)

export type On = "all" | keyof Outcomes

type Completions<W extends Workflow, O extends On> = Paths<W>[O extends "all" ? keyof Outcomes : O]
type MissingOutcome<W extends Workflow, O extends On> =
  O extends On ? [Completions<W, O>] extends [never] ? O : never : never
export type Totals<W extends Workflow, Name extends string, O extends On> =
  Get<Completions<W, O>, Name>["length"]

// Check intervals directly instead of building a union of every allowed count.
export type Range = [min: number, max: number]
type Outside<N extends number, Allowed extends number | Range> =
  [Allowed] extends [Range] ? N extends number
    ? -1 extends Compare<N, Allowed[0]> ? N : 1 extends Compare<N, Allowed[1]> ? N : never
    : never
  : Exclude<N, Allowed>

// Distribute over contracts. A passing rule cannot hide another violation.
type Violations<W extends Workflow, C = Contracts<W>> =
  C extends Contract
    ? [Label<C["name"]>] extends [never] ? "Contract requires a single literal operation name"
      : [C["atMost"]] extends [Safe<C["atMost"]>]
        ? `${C["name"]} may run ${Outside<Totals<W, C["name"], "all">, [0, Minimum<C["atMost"]>]>} times (budget: ${Minimum<C["atMost"]>})`
        : "Contract requires a safe integer limit"
    : never

// Validate actual count keys even if a helper widened the trace to string[].
type OutOfRange<W extends Workflow, Name extends string = Keys<Completions<W, "all">>> =
  Name extends string ? number extends Totals<W, Name, "all"> ? Name : never : never
export type Validate<W extends Workflow> = [OutOfRange<W>] extends [never]
  ? [Violations<W>] extends [never] ? unknown : { error: Violations<W> }
  : { error: `${OutOfRange<W>} has an unknown count or may exceed the safe integer range` }

export type Compose<L extends Workflow, Result extends Workflow, Next extends Workflow = never> =
  L & Known<Evidence<L>> & (IsAny<Evidence<Next>> extends true
    ? { error: "Expected a tracked workflow, received any" }
    : Validate<NoInfer<Result>>)

export type Check<W extends Workflow, Name extends string, O extends On, Allowed extends number | Range, Description extends string> =
  Name extends Names<W> | ([Allowed] extends [0 | [0, 0]] ? string : never)
    ? [MissingOutcome<W, O>] extends [never]
      ? [Outside<Totals<W, Name, O>, Allowed>] extends [never] ? unknown
        : { error: `${Name} may run ${Outside<Totals<W, Name, O>, Allowed>} times (${Description})` }
      : { error: `No completion for ${MissingOutcome<W, O>}` }
    : { error: `Unknown operation: ${Name}` }

// Project the event tree onto two labels only when a relation is checked.
// Keep just the first occurrence of each. There are five possible summaries,
// regardless of how many distinct paths or attempts the workflow contains.
export type Word = "" | "a" | "b" | "ab" | "ba"
type Join<L, R> = L extends "" ? R
  : L extends "a" ? R extends "" | "a" ? L : "ab"
  : L extends "b" ? R extends "" | "b" ? L : "ba"
  : L

// For two labels the first one must lead some child. Letting either
// child go first covers both possible orders without enumerating shuffles.
type Interleave<L, R> = Join<L, R> | Join<R, L>
type Words<T, A, B> = T extends [infer L, infer R] ? Join<Words<L, A, B>, Words<R, A, B>>
  : T extends { readonly parallel: [infer L, infer R] } ? Interleave<Words<L, A, B>, Words<R, A, B>>
  : T extends [] ? ""
  : T extends string ? {} extends Record<T, 1> ? Word : T extends A ? "a" : T extends B ? "b" : ""
  : Word

export type Relation<W extends Workflow, A, B, O extends On, Forbidden> =
  [A | B] extends [Names<W>]
    ? [MissingOutcome<W, O>] extends [never]
      ? [Extract<Words<EventOf<Completions<W, O>>, A, B>, Forbidden>] extends [never]
        ? unknown : { error: "Operation relation can be violated" }
      : { error: `No completion for ${MissingOutcome<W, O>}` }
    : { error: "Unknown operation" }

export type ForbiddenPairs = {
  before: "b" | "ba"
  implies: "a"
  exclusive: "ab" | "ba"
}

export type Rule<Target extends string = string, Selection extends string = On> = {
  on?: Selection
  atMost?: number
  atLeast?: number
  exactly?: number
  never?: true
} & Partial<Record<keyof ForbiddenPairs, Target>>
