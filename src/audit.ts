import { Cause, Context, Data, type Duration, Effect, Exit } from "effect"
import { Ledger, requirements, type AuditRules, type AuditSummary } from "#formver/internal/ledger"
import { activeRuns, withRun } from "#formver/internal/observers"
import type { Known } from "#formver/internal/checks"
import type { AnyEffect } from "#formver/internal/model"

export type { AuditOutcome, AuditRules, AuditSummary, Violation } from "#formver/internal/ledger"

export interface AuditReport<A, E> extends AuditSummary {
  readonly exit: Exit.Exit<A, E>
}

export interface AuditOptions {
  readonly timeout?: Duration.Input
  /** Also receives the report when the caller cancels the running fiber. */
  readonly onReport?: (report: AuditReport<unknown, unknown>) => void
}

export class VerificationError extends Data.TaggedError("VerificationError")<{
  readonly report: AuditReport<unknown, unknown>
}> {
  override get message(): string {
    return this.report.violations.map(v => `${v.operation} violated ${v.rule}`).join(", ")
  }
}

// A typed error here could trigger the leaf's retry or catch. A defect in a
// finalizer could promote a previous typed error to a defect. Use a private
// interruption that only the enclosing guard can recognize and remove.
const blockedBy = Context.Service<symbol>("effect-formver/blockedBy")

/** Attach the label at the leaf, before native combinators can erase its type. */
export function instrument<A, E, R>(
  self: Effect.Effect<A, E, R>, name: string, budget?: number,
): Effect.Effect<A, E, R> {
  return Effect.withFiber(fiber => {
    const active = activeRuns(fiber)
    if (!active) return self
    for (const run of active) {
      if (!run.allows(name, budget)) {
        return Effect.failCause(Cause.annotate(Cause.interrupt(), Context.make(blockedBy, run.id)))
      }
    }
    for (const run of active) run.record(name, budget)
    return self
  })
}

function complete<A, E>(exit: Exit.Exit<A, E>, run: Ledger, timedOut: boolean): AuditReport<A, E> {
  if (Exit.isSuccess(exit)) return { ...run.finish("success"), exit }
  const reasons = exit.cause.reasons.filter(reason =>
    !Cause.isInterruptReason(reason) || Context.getOrUndefined(Cause.reasonAnnotations(reason), blockedBy) !== run.id,
  )
  if (reasons.length === 0 && exit.cause.reasons.length > 0) {
    return { ...run.finish("blocked"), exit: Exit.interrupt() }
  }
  const cause = reasons.length === exit.cause.reasons.length ? exit.cause : Cause.fromReasons(reasons)
  const outcome = Cause.hasDies(cause) ? "defect" : Cause.hasInterrupts(cause) ? "interrupted"
    : timedOut ? "timeout" : "failure"
  return { ...run.finish(outcome), exit: Exit.failCause(cause) }
}

function observe(rules: AuditRules, { timeout, onReport }: AuditOptions, guard: boolean) {
  const checks = requirements(rules)
  return <A, E, R>(self: Effect.Effect<A, E, R>) => Effect.suspend(() => {
    const run = new Ledger(checks, guard)
    const work = withRun(self, run)
    let timedOut = false
    // timeoutOrElse normally drops the losing fiber's exit. Preserve defects
    // raised by cleanup while that fiber is being interrupted.
    let cleanupDefect: Cause.Cause<E> | undefined
    const bounded = timeout === undefined ? work : work.pipe(
      Effect.onExit(exit => {
        if (Exit.isFailure(exit) && Cause.hasDies(exit.cause)) cleanupDefect = exit.cause
        return Effect.void
      }),
      Effect.timeoutOrElse({
        duration: timeout,
        orElse: (): Effect.Effect<never, E | Cause.TimeoutError> => {
          if (cleanupDefect) return Effect.failCause(cleanupDefect)
          timedOut = true
          return Effect.fail(new Cause.TimeoutError())
        },
      }),
      // External cancellation skips orElse. Keep the caller's interrupt
      // and append only missing defects from the cancelled worker.
      Effect.onExit(exit => {
        if (!cleanupDefect || Exit.isSuccess(exit) || !Cause.hasInterruptsOnly(exit.cause)) return Effect.void
        return Effect.failCause(Cause.fromReasons<never>(cleanupDefect.reasons.filter(Cause.isDieReason)))
      }),
    )
    let finished = false
    const finish = (exit: Exit.Exit<A, E | Cause.TimeoutError>) => {
      finished = true
      const report = Object.freeze(complete(exit, run, timedOut))
      onReport?.(report)
      return report
    }
    // External interruption can bypass the success continuation. Publish
    // the final report in an uninterruptible finalizer in that case.
    return Effect.onExit(Effect.map(Effect.exit(bounded), finish), exit =>
      Exit.isFailure(exit) && !finished ? Effect.sync(() => { finish(Exit.failCause(exit.cause)) }) : Effect.void)
  })
}

export interface Audit<Timeout> {
  <W extends AnyEffect>(self: W & Known<W>): Effect.Effect<
    AuditReport<Effect.Success<W>, Effect.Error<W> | Timeout>, never, Effect.Services<W>
  >
}

/** Inspect one execution, including native combinators, without preventing calls. */
export function audit(rules?: AuditRules, options?: Omit<AuditOptions, "timeout"> & { timeout?: never }): Audit<never>
export function audit(rules: AuditRules, options: AuditOptions): Audit<Cause.TimeoutError>
export function audit(rules: AuditRules = {}, options: AuditOptions = {}): unknown {
  return observe(rules, options, false)
}

export interface Enforce<Timeout> {
  <W extends AnyEffect>(self: W & Known<W>): Effect.Effect<
    Effect.Success<W>, Effect.Error<W> | Timeout | VerificationError, Effect.Services<W>
  >
}

/** Prevent irrevocable violations and check the remaining rules on completion. */
export function enforce(rules?: AuditRules, options?: Omit<AuditOptions, "timeout"> & { timeout?: never }): Enforce<never>
export function enforce(rules: AuditRules, options: AuditOptions): Enforce<Cause.TimeoutError>
export function enforce(rules: AuditRules = {}, options: AuditOptions = {}): unknown {
  const inspect = observe(rules, options, true)
  return <A, E, R>(self: Effect.Effect<A, E, R>) => Effect.flatMap(inspect(self),
    (report): Effect.Effect<A, E | Cause.TimeoutError | VerificationError> => {
      if (report.outcome === "defect" || report.outcome === "interrupted") return report.exit
      return report.violations.length ? Effect.fail(new VerificationError({ report })) : report.exit
    })
}
