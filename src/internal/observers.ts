// oxlint-disable effecttsgo/experimental-api-usage -- runtime fiber tracking requires Effect v4 Supervisor and Fiber APIs
import { Context, Effect, Fiber, Scope, Supervisor, Tracer } from "effect"
import type { Ledger } from "#formver/internal/ledger"

type Observed = Fiber.Fiber<unknown, unknown>
type Runs = readonly Ledger[]

// Context travels across forks. Fiber identity survives a replacement of that
// context. Keep both so a finalizer can use the runs active at scope close.
const inherited = Context.Reference<Runs | undefined>("effect-formver/runs", { defaultValue: () => undefined })
const runs = new WeakMap<Observed, Runs>()

export function activeRuns(fiber: Observed) {
  // A borrowed context may live for a single expression. Only a guard
  // or an actual fork can establish membership for the whole fiber.
  return runs.get(fiber) ?? fiber.getRef(inherited)
}

const children: Supervisor.Supervisor = {
  onStart(child, parent) {
    // Race participants start synchronously without a parent argument.
    const source = parent ?? Fiber.getCurrent()
    const active = source && activeRuns(source)
    if (active) runs.set(child, active)
  },
  onEnd: child => { runs.delete(child) },
  onBlock() {},
  onUnblock() {},
}

// Scope.close can restore an earlier tracer and supervisor just before a
// fork. Reattach the observers before the next instruction creates a child.
// Leave the caller's services in an open scope alone. Effect compares
// service identity when resetting updateServiceScoped at close.
function restore(fiber: Observed, cache: Fiber.Fiber.Cache) {
  const active = runs.get(fiber)
  if (!active) return
  if (fiber.getRef(inherited) === active) {
    if (cache.tracer === fiber.cache.tracer && cache.supervisor === fiber.cache.supervisor) return
    const scope = Context.getOrUndefined(fiber.context, Scope.Scope)
    if (scope && scope.state._tag !== "Closed") return
  }
  const next = withObservers(fiber.context, active)
  if (next !== fiber.context) fiber.setContext(next)
}

// Tracer.context is Effect's public hook around a primitive. Forward spans
// and evaluation to the caller exactly once, including across nested audits.
const wrapped = new WeakSet<Tracer.Tracer>()
function observing(tracer: Tracer.Tracer): Tracer.Tracer {
  if (wrapped.has(tracer)) return tracer
  const observer = Tracer.make({
    span: options => tracer.span(options),
    context(primitive, fiber) {
      const { context, cache } = fiber
      try {
        return tracer.context ? tracer.context(primitive, fiber) : primitive["~effect/Effect/evaluate"](fiber)
      } finally {
        if (context !== fiber.context) restore(fiber, cache)
      }
    },
  })
  wrapped.add(observer)
  return observer
}

export function withObservers<R>(context: Context.Context<R>, active: Runs) {
  const supervisor = Context.get(context, Supervisor.Supervisor)
  const combined = supervisor ? Supervisor.combine(supervisor, children) : children
  if (supervisor !== combined) context = Context.add(context, Supervisor.Supervisor, combined)
  const tracer = Context.get(context, Tracer.Tracer)
  const observer = observing(tracer)
  if (observer !== tracer) context = Context.add(context, Tracer.Tracer, observer)
  return Context.get(context, inherited) === active ? context : Context.add(context, inherited, active)
}

export function withRun<A, E, R>(self: Effect.Effect<A, E, R>, run: Ledger): Effect.Effect<A, E, R> {
  return Effect.withFiber(fiber => {
    const previous = runs.get(fiber)
    const active = [...(activeRuns(fiber) ?? []), run]
    return Effect.acquireUseRelease(
      Effect.sync(() => {
        const saved = fiber.context
        fiber.setContext(withObservers(saved, active))
        runs.set(fiber, active)
        return saved
      }),
      () => self,
      saved => Effect.sync(() => {
        if (previous) runs.set(fiber, previous)
        else runs.delete(fiber)
        fiber.setContext(saved)
      }),
    )
  })
}
