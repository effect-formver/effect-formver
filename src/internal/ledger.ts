import type { Rule } from "#formver/internal/checks"

const outcomes = ["all", "success", "failure", "defect", "interrupted", "timeout", "blocked"] as const
type Selection = typeof outcomes[number]
export type AuditOutcome = Exclude<Selection, "all">
export type AuditRules = Readonly<Record<string, Rule<string, Selection>>>

type CountCheck = { rule: "atMost" | "atLeast" | "exactly" | "never"; expected: number }
type RelationCheck = { rule: "before" | "implies" | "exclusive"; target: string }
type Requirement = { operation: string; on: Selection } & (CountCheck | RelationCheck)

export type Violation = Readonly<{ operation: string } & ((CountCheck & { actual: number }) | RelationCheck)>

export interface AuditSummary {
  readonly outcome: AuditOutcome
  readonly counts: Readonly<Record<string, number | undefined>>
  readonly violations: readonly Violation[]
}

// Reject keys that Object.entries would silently skip, including an object
// literal's special __proto__ setter. Computed ["__proto__"] is a normal key.
function checkRuleObject(value: unknown): void {
  if (value && typeof value === "object") {
    const prototype = Object.getPrototypeOf(value)
    if ((prototype === Object.prototype || prototype === null)
      && Reflect.ownKeys(value).length === Object.keys(value).length) return
  }
  throw new TypeError("Expected a plain object with enumerable string keys")
}

// Copy rules once, before execution. Dynamic inputs must be valid even if
// the caller got them from untyped JSON.
export function requirements(rules: AuditRules): readonly Requirement[] {
  const checks: Requirement[] = []
  checkRuleObject(rules)
  for (const [operation, fields] of Object.entries(rules)) {
    checkRuleObject(fields)
    const on = fields.on === undefined ? "all" : fields.on
    if (!outcomes.includes(on)) throw new TypeError(`Invalid outcome for ${operation}`)
    const start = checks.length
    for (const [rule, value] of Object.entries(fields)) {
      switch (rule) {
        case "on": break
        case "never":
          if (value !== true) throw new TypeError("never requires true")
          checks.push({ operation, on, rule, expected: 0 })
          break
        case "atMost": case "atLeast": case "exactly":
          if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
            throw new TypeError(`${rule} requires a non-negative safe integer`)
          }
          checks.push({ operation, on, rule, expected: value })
          break
        case "before": case "implies": case "exclusive":
          if (typeof value !== "string" || value === operation) throw new TypeError(`Invalid ${rule} target`)
          checks.push({ operation, on, rule, target: value })
          break
        default: throw new TypeError(`Unknown rule ${rule}`)
      }
    }
    if (checks.length === start) throw new TypeError(`Missing rule for ${operation}`)
  }
  return checks
}

interface Entry {
  count: number
  readonly first: number
  limit: number
}

// One ledger per execution, shared by its children. Counts and the first
// occurrence of each label suffice for every rule, even on long retries.
export class Ledger {
  readonly id = Symbol()
  private readonly entries = new Map<string, Entry>()
  private readonly checks: readonly Requirement[]
  private readonly enforce: boolean
  private blocked?: Violation
  private closed = false

  constructor(checks: readonly Requirement[], enforce: boolean) {
    this.checks = checks
    this.enforce = enforce
  }

  // A preflight can only reject a violation that no future call or outcome
  // could repair. Check every enclosing ledger before recording the call.
  allows(name: string, budget?: number): boolean {
    if (!this.enforce || this.closed) return true
    const entry = this.entries.get(name)
    const actual = (entry?.count ?? 0) + 1
    const expected = Math.min(budget ?? Infinity, entry?.limit ?? Infinity)
    if (actual > expected) {
      this.blocked ??= { operation: name, rule: "atMost", expected, actual }
      return false
    }
    for (const check of this.checks) {
      if (check.on !== "all") continue
      const violation = this.violation(check, name)
      if (violation) {
        this.blocked ??= violation
        return false
      }
    }
    return true
  }

  record(name: string, budget = Infinity): void {
    if (this.closed) return
    const entry = this.entries.get(name)
    if (entry) {
      entry.count++
      entry.limit = Math.min(entry.limit, budget)
    } else {
      this.entries.set(name, { count: 1, first: this.entries.size, limit: budget })
    }
  }

  private violation(check: Requirement, next?: string): Violation | undefined {
    const { operation, rule } = check
    const entry = this.entries.get(operation)
    if ("expected" in check) {
      if (next !== undefined && operation !== next) return undefined
      const actual = (entry?.count ?? 0) + (next === operation ? 1 : 0)
      const below = next === undefined && actual < check.expected && (rule === "atLeast" || rule === "exactly")
      const above = actual > check.expected && rule !== "atLeast"
      if (below || above) return { operation, rule: check.rule, expected: check.expected, actual }
      return undefined
    }
    const { target } = check
    const other = this.entries.get(target)
    const first = entry?.first ?? (next === operation ? this.entries.size : undefined)
    const second = other?.first ?? (next === target ? this.entries.size : undefined)
    const failed = rule === "before" ? second !== undefined && (first === undefined || first > second)
      : rule === "implies" ? next === undefined && first !== undefined && second === undefined
      : first !== undefined && second !== undefined
    if (failed) return { operation, rule: check.rule, target }
    return undefined
  }

  finish(outcome: AuditOutcome): AuditSummary {
    this.closed = true
    // A native catchCause or a nested audit can recover the interruption.
    // The prevented call still determines the result of this guard.
    if (this.blocked && (outcome === "success" || outcome === "failure")) outcome = "blocked"
    const counts: Record<string, number> = Object.create(null)
    const violations: Violation[] = this.blocked ? [this.blocked] : []
    for (const [operation, { count, limit }] of this.entries) {
      counts[operation] = count
      if (count > limit) violations.push({ operation, rule: "atMost", expected: limit, actual: count })
    }
    for (const check of this.checks) {
      if (check.on !== "all" && check.on !== outcome) continue
      const violation = this.violation(check)
      if (violation) violations.push(violation)
    }
    return { outcome, counts: Object.freeze(counts), violations: Object.freeze(violations) }
  }
}
