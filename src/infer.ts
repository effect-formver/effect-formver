import type { Effect } from "effect"
import type { Maximum, Minimum } from "#formver/internal/arithmetic"
import type { ForbiddenPairs, On, Relation, Totals } from "#formver/internal/checks"
import type { AnyEffect, Get, Names, Outcomes, Paths, Workflow } from "#formver/internal/model"
import type { Checked, Input, Unwrap } from "#formver/verify"

// Preserve separate upper bounds when the caller chooses between workflows.
type Upper<P extends Outcomes, Name extends string> =
  P extends Outcomes ? Maximum<Get<P[keyof Outcomes], Name>["length"]> : never

/** Inspect all per-operation upper bounds, e.g. Calls<typeof checkout>. */
export type Calls<I extends Input> = Bounds<Unwrap<I>>
type Bounds<W extends Workflow> = {
  [Name in Names<W>]: {} extends Record<Name, 1> ? number : Upper<Paths<W>, Name>
}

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
