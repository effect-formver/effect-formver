import { type Context, Effect, type Result } from "effect"
import type { Known } from "#formver/internal/checks"
import type { AnyEffect, Contracts, Evidence, Inline, Outcomes, Paths, TraceOf, Tracked, Workflow } from "#formver/internal/model"
import { activeRuns, withObservers } from "#formver/internal/observers"

type MapPaths<P extends Outcomes, B> = P extends Outcomes
  ? [B] extends [never] ? { success: never; failure: P["failure"] } : P
  : never

type Mapped<W extends Workflow, B> = Tracked<
  B, Effect.Error<W>, Effect.Services<W>, TraceOf<W>,
  MapPaths<Paths<W>, B>, Contracts<W>
>

export interface MapStep<A, B> {
  <W extends Workflow<A>>(self: W & Known<Evidence<W>>): Mapped<W, B>
}

/** A polymorphic identity keeps the input even when the step is built first. */
export interface IdentityMap {
  <W extends Workflow>(self: W & Known<Evidence<W>>): Mapped<W, Effect.Success<W>>
}

/** Transform the successful value without adding an invocation. */
export function map<W extends Workflow, B>(
  self: W & Known<Evidence<W>>, f: (value: Effect.Success<W>) => B,
): Mapped<W, B>
export function map<W extends Workflow, B>(f: Inline<W, (value: Effect.Success<W>) => B>):
  (self: W & Known<Evidence<W>>) => Mapped<W, B>
// Functions returning never or any also satisfy an identity signature.
// Preserve their actual result type through the ordinary overload instead.
export function map<F extends <T>(value: T) => T>(
  f: F & Known<ReturnType<F>> & (unknown extends ReturnType<F> ? unknown : never),
): IdentityMap
export function map<A, B>(f: (value: A) => B): MapStep<A, B>
export function map<A, B>(...args:
  | [f: (value: A) => B]
  | [self: Effect.Effect<A, unknown, unknown>, f: (value: A) => B]
): unknown {
  if (args.length === 2) return Effect.map(args[0], args[1])
  return (self: Effect.Effect<A, unknown, unknown>) => Effect.map(self, args[0])
}

type ErrorPaths<P extends Outcomes, E> = P extends Outcomes
  ? [E] extends [never] ? { success: P["success"]; failure: never } : P
  : never
type ErrorMapped<W extends Workflow, E> = Tracked<
  Effect.Success<W>, E, Effect.Services<W>, TraceOf<W>, ErrorPaths<Paths<W>, E>, Contracts<W>
>

export interface MapError<E, E2> {
  <W extends Workflow<unknown, E>>(self: W & Known<Evidence<W>>): ErrorMapped<W, E2>
}

/** Transform a typed error without erasing counts or contracts. */
export function mapError<W extends Workflow, E2>(f: Inline<W, (error: Effect.Error<W>) => E2>):
  (self: W & Known<Evidence<W>>) => ErrorMapped<W, E2>
export function mapError<E, E2>(f: (error: E) => E2): MapError<E, E2>
export function mapError<E, E2>(f: (error: E) => E2): unknown {
  return (self: Effect.Effect<unknown, E, unknown>) => Effect.mapError(self, f)
}

/** Move typed failures to defects. Only the original successes can complete normally. */
export function orDie<W extends Workflow>(self: W & Known<Evidence<W>>): ErrorMapped<W, never>
export function orDie(self: Workflow): AnyEffect {
  return Effect.orDie(self)
}

type Captured<P extends Outcomes> = P extends Outcomes ? { success: P[keyof Outcomes]; failure: never } : never
type ResultWorkflow<W extends Workflow> = Tracked<
  Result.Result<Effect.Success<W>, Effect.Error<W>>, never, Effect.Services<W>,
  TraceOf<W>, Captured<Paths<W>>, Contracts<W>
>

/** Capture a typed error as a Result. Defects and interruption still propagate. */
export function result<W extends Workflow>(self: W & Known<Evidence<W>>): ResultWorkflow<W>
export function result(self: Workflow): AnyEffect {
  return Effect.result(self)
}

type Provided<W extends Workflow, I> = Tracked<
  Effect.Success<W>, Effect.Error<W>, Exclude<Effect.Services<W>, I>,
  TraceOf<W>, Paths<W>, Contracts<W>
>
export interface ProvideService<I> {
  <W extends Workflow>(self: W & Known<Evidence<W>>): Provided<W, I>
}

/** Supply a service value without changing the workflow's call history. */
export function provideService<I, S>(key: Context.Key<I, S>, implementation: NoInfer<S>): ProvideService<I>
export function provideService<I, S>(key: Context.Key<I, S>, implementation: S): unknown {
  return Effect.provideService(key, implementation)
}

type Contextual<W extends AnyEffect> = W extends Workflow
  ? Provided<W, Effect.Services<W>>
  : Effect.Effect<Effect.Success<W>, Effect.Error<W>>
// Only services present in every alternative are safe to use.
type Available<C> = [C] extends [Context.Context<infer R>] ? R : never

export interface SetContext<R> {
  <W extends Effect.Effect<unknown, unknown, R>>(
    self: W & Known<W> & (W extends Workflow ? Known<Evidence<W>> : unknown),
  ): Contextual<W>
}

/** Replace all services while carrying the current observers across the boundary. */
export function setContext<C extends Context.Context<never>>(
  context: C & Known<C> & Known<Available<C>>,
): SetContext<Available<C>>
export function setContext<R>(context: Context.Context<R>): unknown {
  return <A, E>(self: Effect.Effect<A, E, R>) => Effect.withFiber(fiber => {
    const active = activeRuns(fiber)
    return Effect.setContext(self, active ? withObservers(context, active) : context)
  })
}
