import { Effect } from "effect"
import { instrument } from "#formver/audit"
import type { Compose, Known, Label, LiteralOption } from "#formver/internal/checks"
import type {
  Add, AnyEffect, Compact, Contracts, Dynamic, Evidence, History, Inline, Outcomes, Paths,
  Sequence, TraceOf, Tracked, Untracked, Workflow,
} from "#formver/internal/model"

type Invocation<Name extends string> = Record<Name, [1]> & History<Name, Name>
// Resolve reachability before comparing leaves. Keeping the never tests
// inside Leaf lets TypeScript equate a failed-only leaf with a fallible one.
type Invoke<A, Name extends string> = [A] extends [never] ? never : Invocation<Name>
type Leaf<S, F> = { success: S; failure: F }

// A union selected before labeling stays fixed for the duration of a run.
type LeafPaths<W extends AnyEffect, Name extends string> = W extends AnyEffect
  ? Leaf<Invoke<Effect.Success<W>, Name>, Invoke<Effect.Error<W>, Name>>
  : never

/** A reusable pipe step that labels one Effect with an optional call limit. */
export type Operation<Name extends string, Limit extends number = never> =
  <A, E, R, W extends Effect.Effect<A, E, R> = Effect.Effect<A, E, R>>(
    effect: W & Known<W> & Untracked,
  ) => Tracked<
    Effect.Success<W>, Effect.Error<W>, Effect.Services<W>, [Name], LeafPaths<W, Name>,
    Limit extends number ? { name: Name; atMost: Limit } : never
  >

/** Mark one execution of a leaf Effect as one invocation of this operation. */
export function operation<const Name extends string>(name: Name & Label<Name>): Operation<`${Name}`>
/** Enforce a shared per-run budget whenever this label is composed through V. */
export function operation<const Name extends string, const Limit extends number>(
  name: Name & Label<Name>,
  options: LiteralOption<"atMost", Limit>,
): Operation<`${Name}`, NoInfer<Limit>>
export function operation(name: string, options?: { atMost: number }) {
  const limit = options?.atMost
  if (typeof name !== "string") throw new TypeError("Expected an operation name")
  if (options !== undefined && (limit === undefined || !Number.isSafeInteger(limit) || limit < 1)) {
    throw new TypeError("An operation budget must be a positive safe integer")
  }
  return (effect: AnyEffect) => instrument(effect, name, limit)
}

type Sequenced<
  L extends Workflow, R extends Workflow, Next extends Outcomes = Paths<R>, A = Effect.Success<R>,
> = Tracked<
  A,
  Effect.Error<L | R>,
  Effect.Services<L | R>,
  Compact<[...TraceOf<L>, ...TraceOf<R>]>,
  Sequence<Paths<L>, Next>,
  Contracts<L | R>
>

export interface AndThen<R extends Workflow> {
  <L extends Workflow>(self: Compose<L, Sequenced<L, R>>): Sequenced<L, R>
}

/** Run next on success. Both sides contribute to the upper bound. */
export function andThen<R extends Workflow>(next: R & Known<Evidence<R>>): AndThen<R>
export function andThen(next: Workflow): unknown {
  return (self: AnyEffect) => Effect.flatMap(self, () => next)
}

// A fixed finalizer follows either modeled completion. Keep alternatives
// separate across retries, just as for a preselected andThen step.
type Finalized<L extends Outcomes, R extends Outcomes> =
  L extends Outcomes ? R extends Outcomes ? {
    [K in keyof Outcomes]: Add<L[K], R["success"]>
  } : never : never

type Ensured<L extends Workflow, R extends Workflow<unknown, never>> = Tracked<
  Effect.Success<L>, Effect.Error<L>, Effect.Services<L | R>,
  Compact<[...TraceOf<L>, ...TraceOf<R>]>,
  Finalized<Paths<L>, Paths<R>>,
  Contracts<L | R>
>

export interface Ensuring<R extends Workflow<unknown, never>> {
  <L extends Workflow>(self: Compose<L, Ensured<L, R>>): Ensured<L, R>
}

/** Run tracked, infallible cleanup while preserving the original result. */
export function ensuring<R extends Workflow<unknown, never>>(finalizer: R & Known<Evidence<R>>): Ensuring<R>
export function ensuring(finalizer: Workflow<unknown, never>): unknown {
  return (self: AnyEffect) => Effect.ensuring(self, finalizer)
}

type FlatMapped<L extends Workflow, R extends Workflow> = Sequenced<L, R, Dynamic<R>>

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
  Compact<[...TraceOf<L>, ...TraceOf<R>]>,
  Recover<Paths<L>, Dynamic<R>>,
  Contracts<L | R>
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
  Compact<[...TraceOf<L>, ...TraceOf<S | F>]>,
  Match<Paths<L>, Dynamic<S>, Dynamic<F>>,
  Contracts<L | S | F>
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
  const snapshot = { onSuccess: handlers.onSuccess.bind(handlers), onFailure: handlers.onFailure.bind(handlers) }
  return (self: Effect.Effect<A, E, unknown>) => Effect.matchEffect(self, snapshot)
}
