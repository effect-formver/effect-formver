import { Effect, Result } from "effect"
import type { Known, Validate } from "#formver/internal/checks"
import type {
  Add, AnyEffect, CompactChoices, Contracts, Counts, EventOf, Evidence, Outcomes, Paths,
  Trace, TraceOf, Tracked, Workflow,
} from "#formver/internal/model"

// Both children finish on modeled paths. Keep a fork in the event history
// so relationship proofs consider every possible first-occurrence order.
type Together<L extends Counts, R extends Counts> =
  Add<L, R, { readonly parallel: [EventOf<L>, EventOf<R>] }>
type ParallelPaths<L extends Outcomes, R extends Outcomes> =
  L extends Outcomes ? R extends Outcomes ? {
    success: Together<L["success"], R["success"]>
    failure: Together<L["failure"], R[keyof Outcomes]> | Together<L["success"], R["failure"]>
  } : never : never

type Group = readonly [Workflow, ...Workflow[]]
type Summary = { paths: Outcomes; trace: Trace }
type GroupSummaries<G extends Group> = { [K in keyof G]: { paths: Paths<G[K]>; trace: TraceOf<G[K]> } }
type Merge<L extends Summary, R extends Summary> = {
  paths: ParallelPaths<L["paths"], R["paths"]>
  trace: CompactChoices<[...L["trace"], ...R["trace"]]>
}

// Combine adjacent pairs to keep the event tree shallow even for a wide group.
type Collect<Layer extends readonly Summary[], Next extends Summary[] = []> =
  Layer extends readonly [infer L extends Summary, infer R extends Summary, ...infer More extends Summary[]]
    ? Collect<More, [...Next, Merge<L, R>]>
    : Next extends [] ? Layer[0] : Collect<[...Next, ...Layer]>

type Parallel<G extends Group, Info extends Summary = Collect<GroupSummaries<G>>> = Tracked<
  [Info["paths"]["success"]] extends [never] ? never : { -readonly [K in keyof G]: Effect.Success<G[K]> },
  Effect.Error<G[number]>, Effect.Services<G[number]>, Info["trace"], Info["paths"], Contracts<G[number]>
>

/**
 * Run a readonly tuple concurrently and wait for every typed result. Return
 * values in input order or propagate the first typed error in input order.
 */
export function parallel<const G extends Group>(
  workflows: G & Known<Evidence<G[number]>> & (
    number extends G["length"] ? never
    : [Extract<G, Workflow[]>] extends [never] ? Validate<NoInfer<Parallel<G>>>
    : { error: "A mutable tuple can change length. Use a readonly tuple." }
  ),
): Parallel<G>
export function parallel(workflows: Group): AnyEffect {
  return Effect.flatMap(Effect.all([...workflows], { concurrency: "unbounded", mode: "result" }), results => {
    const values: unknown[] = []
    for (const item of results) {
      if (Result.isFailure(item)) return Effect.fail(item.failure)
      values.push(item.success)
    }
    return Effect.succeed(values)
  })
}
