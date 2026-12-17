import { Effect } from "effect"
import ts from "@typescript/typescript6"

interface Options {
  target: string
  budget: number
}

export type Verdict =
  | { _tag: "Proven"; maximum: number }
  | { _tag: "Violated"; path: string[] }
  | { _tag: "Unknown"; reason: string }

export function verify(options: Options) {
  return (source: string): Effect.Effect<Verdict> =>
    Effect.sync(() => {
      try {
        return analyze(source, options)
      } catch (error) {
        if (!(error instanceof SyntaxError)) throw error
        return { _tag: "Unknown" as const, reason: error.message }
      }
    })
}

function analyze(source: string, { target, budget }: Options): Verdict {
  if (!Number.isSafeInteger(budget) || budget < 0) {
    return { _tag: "Unknown", reason: "Expected a non-negative safe integer budget" }
  }
  const scanner = ts.createScanner(ts.ScriptTarget.Latest, true, ts.LanguageVariant.Standard, source, () => {
    throw new SyntaxError("Invalid TypeScript token")
  })
  scanner.scan()
  const token = () => scanner.getTokenText()
  function take(text: string) {
    if (token() !== text) return false
    scanner.scan()
    return true
  }
  function requireTokens(...tokens: string[]) {
    for (const text of tokens) {
      if (!take(text)) throw new SyntaxError(`Expected ${text}, found ${token() || "end of input"}`)
    }
  }
  function endStatement() {
    if (!take(";") && token() && !scanner.hasPrecedingLineBreak()) {
      throw new SyntaxError("Expected end of statement")
    }
  }

  requireTokens("import", "{", "Effect", "}", "from")
  if (!take("'effect'")) requireTokens('"effect"')
  endStatement()
  const operations = new Set<string>()
  while (take("declare")) {
    if (scanner.hasPrecedingLineBreak()) throw new SyntaxError("Expected declare const on one line")
    requireTokens("const")
    const name = token()
    if (
      scanner.getToken() !== ts.SyntaxKind.Identifier ||
      scanner.getTokenValue() !== name ||
      operations.has(name) || name === "Effect" || name === "workflow"
    ) {
      throw new SyntaxError(`Invalid or duplicate operation: ${name}`)
    }
    requireTokens(name, ":", "Effect", ".", "Effect", "<", "void", ",", "string", ">")
    endStatement()
    operations.add(name)
  }
  if (!operations.has(target)) throw new SyntaxError(`Undeclared target: ${target}`)
  requireTokens("export", "const", "workflow", "=")

  type Step = { name: string; outcome: "success" | "failure" }

  // Every operation can fail independently. A longest successful run
  // can also fail on its last call, preserving every operation count.
  function expression(depth = 0): Step[] {
    if (depth > 128) throw new SyntaxError("Workflow nesting exceeds 128")
    const name = token()
    if (operations.has(name)) {
      scanner.scan()
      return [{ name, outcome: "success" }]
    }
    requireTokens("Effect", ".")
    const retry = take("retry")
    if (!retry) requireTokens("andThen")
    requireTokens("(")
    const first = expression(depth + 1)
    requireTokens(",")
    let calls: Step[]
    if (retry) {
      requireTokens("{", "times", ":")
      const literal = token()
      if (!/^(0|[1-9]\d*)$/.test(literal)) {
        throw new SyntaxError(`Expected literal retry count, found ${literal || "end of input"}`)
      }
      scanner.scan()
      take(",")
      requireTokens("}")
      const times = Number(literal)
      if (first.length * (times + 1) > 10_000) throw new SyntaxError("Path exceeds 10000 calls")
      const failed = first.slice()
      failed[failed.length - 1] = { ...failed[failed.length - 1], outcome: "failure" }
      calls = Array(times).fill(failed).flat().concat(first)
    } else {
      calls = first.concat(expression(depth + 1))
    }
    take(",")
    requireTokens(")")
    if (calls.length > 10_000) throw new SyntaxError("Path exceeds 10000 calls")
    return calls
  }

  const calls = expression()
  endStatement()
  if (token()) throw new SyntaxError("Unexpected trailing code")
  const maximum = calls.filter(step => step.name === target).length
  return maximum <= budget
    ? { _tag: "Proven", maximum }
    : { _tag: "Violated", path: calls.map(step => `${step.name}: ${step.outcome}`) }
}
