import { Effect } from "effect"
import type { Compose, Known } from "#formver/internal/checks"
import type {
  AnyEffect, CompactChoices, Contract, Contracts, Dynamic, Evidence, Inline, Outcomes, Paths, Sequence, Trace, TraceOf, Tracked, Workflow,
} from "#formver/internal/model"

// Keep the two histories separate while the same boolean is in scope.
// Distributing over P preserves a workflow that was selected before running.
declare const decision: unique symbol
type Alternatives = { onTrue: Outcomes; onFalse: Outcomes }
type Initial<P extends Outcomes> = P extends Outcomes ? { onTrue: P; onFalse: P } : never
type Combined<S extends Alternatives> = S extends Alternatives ? {
  [K in keyof Outcomes]: S["onTrue"][K] | S["onFalse"][K]
} : never
type SelectedValue<A, B> =
  | { readonly selected: true; readonly value: A }
  | { readonly selected: false; readonly value: B }

/** The same choice controls every branch until endDecision. */
export interface Decision<A, B, E, R, T extends Trace, S extends Alternatives, C extends Contract>
  extends Tracked<SelectedValue<A, B>, E, R, T, Combined<S>, C> {
  readonly [decision]: S
}

type Active<A = unknown, B = unknown> = Decision<A, B, unknown, unknown, Trace, Alternatives, Contract>
type Decided<W extends Workflow> = Decision<
  Effect.Success<W>, Effect.Success<W>, Effect.Error<W>, Effect.Services<W>,
  TraceOf<W>, Initial<Paths<W>>, Contracts<W>
>

export interface Decide<A> {
  <W extends Workflow<A>>(self: W & Known<Evidence<W>>): Decided<W>
}

/** Evaluate one predicate on success and carry the result through separate callbacks. */
export function decide<W extends Workflow>(predicate: Inline<W, (value: Effect.Success<W>) => boolean>):
  (self: W & Known<Evidence<W>>) => Decided<W>
export function decide<A>(predicate: (value: A) => boolean): Decide<A>
export function decide<A>(predicate: (value: A) => boolean): unknown {
  return (self: Effect.Effect<A, unknown, unknown>) =>
    Effect.map(self, value => ({ selected: predicate(value), value }))
}

type Branches<A, B, Yes, No> = { onTrue: (value: A) => Yes; onFalse: (value: B) => No }
type BranchValue<L extends Active, Flag extends boolean> =
  Extract<Effect.Success<L>, { selected: Flag }>["value"]
type Continued<S extends Alternatives, Yes extends Workflow, No extends Workflow> =
  S extends Alternatives ? {
    onTrue: Sequence<S["onTrue"], Dynamic<Yes>>
    onFalse: Sequence<S["onFalse"], Dynamic<No>>
  } : never
type Branched<L extends Active, Yes extends Workflow, No extends Workflow> = Decision<
  Effect.Success<Yes>, Effect.Success<No>, Effect.Error<L | Yes | No>, Effect.Services<L | Yes | No>,
  CompactChoices<[...TraceOf<L>, ...TraceOf<Yes | No>]>,
  Continued<L[typeof decision], Yes, No>, Contracts<L | Yes | No>
>

export interface Branch<A, B, Yes extends Workflow, No extends Workflow> {
  <L extends Active<A, B>>(self: Compose<L, Branched<L, Yes, No>, Yes | No>): Branched<L, Yes, No>
}

/** Run only the handler selected by decide and retain its value for the next branch. */
export function branch<L extends Active, Yes extends Workflow, No extends Workflow>(
  handlers: Active extends L ? never : Branches<BranchValue<L, true>, BranchValue<L, false>, Yes, No>,
): (self: Compose<L, Branched<L, Yes, No>, Yes | No>) => Branched<L, Yes, No>
export function branch<A, B, Yes extends Workflow, No extends Workflow>(
  handlers: Branches<A, B, Yes, No>,
): Branch<A, B, Yes, No>
export function branch<A, B>(handlers: Branches<A, B, Workflow, Workflow>): unknown {
  const onTrue = handlers.onTrue.bind(handlers)
  const onFalse = handlers.onFalse.bind(handlers)
  return (self: Effect.Effect<SelectedValue<A, B>, unknown, unknown>) =>
    Effect.flatMap(self, choice => {
      const step = choice.selected ? onTrue(choice.value) : onFalse(choice.value)
      return Effect.map(step, value => ({ selected: choice.selected, value }))
    })
}

type Ended<W extends Active> = Tracked<
  Effect.Success<W>["value"], Effect.Error<W>, Effect.Services<W>, TraceOf<W>, Paths<W>, Contracts<W>
>

/** Return the last branch result while retaining the correlated histories. */
export function endDecision<W extends Active>(self: W & Known<Evidence<W>>): Ended<W>
export function endDecision(self: Active): AnyEffect {
  return Effect.map(self, choice => choice.value)
}
