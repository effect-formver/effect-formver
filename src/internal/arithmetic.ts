import type { Types } from "effect"
import type { Ordering } from "effect/Ordering"

// Effect's Number operations return number. Verification needs literal types
// even for millions of retries, so work with one decimal digit at a time.
// A result outside the safe range widens to number and fails verification.

// TypeScript declares Number.MAX_SAFE_INTEGER as number. We need its literal.
export type MaxSafeInteger = 9_007_199_254_740_991

type Digit = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9
type Units = { [D in Digit]: Types.TupleOf<D, 1> }
type CompareDigit<X extends Digit, Y extends Digit> =
  X extends Y ? 0 : Units[X] extends [...Units[Y], ...1[]] ? 1 : -1

// The longer integer wins. For equal lengths keep the first differing digit.
type CompareText<A extends string, B extends string, First extends Ordering = 0> =
  A extends `${infer X extends Digit}${infer L}`
    ? B extends `${infer Y extends Digit}${infer R}`
      ? CompareText<L, R, First extends 0 ? CompareDigit<X, Y> : First>
      : 1
    : B extends "" ? First : -1

export type Safe<N extends number> = N extends number
  ? `${N}` extends `-${string}` ? never
    : `${N}` extends `${bigint}` ? CompareText<`${N}`, `${MaxSafeInteger}`> extends 1 ? never : N
    : never
  : never

type Exact<N extends number> = [N] extends [Safe<N>] ? N : number

// Distribute over both inputs so an outlying count is visible even when
// another path satisfies the same rule.
export type Compare<A extends number, B extends number> =
  number extends A | B ? Ordering
  : A extends number ? B extends number ? CompareText<`${A}`, `${B}`> : never : never

type Extreme<N extends number, Direction extends Ordering, All extends number = N> =
  number extends N ? number
  : N extends number ? Direction extends Compare<N, All> ? never : N : never

export type Minimum<N extends number> = Extreme<N, 1>
export type Maximum<N extends number> = Extreme<N, -1>

// Least significant digit first. All intermediate tuples are small, even
// when the final result uses all 16 digits of the safe integer range.
type Digits<S extends string, Out extends Digit[] = []> =
  S extends `${infer D extends Digit}${infer Rest}` ? Digits<Rest, [D, ...Out]> : Out
type Head<T extends Digit[]> = T extends [infer D extends Digit, ...Digit[]] ? D : 0
type Tail<T extends Digit[]> = T extends [Digit, ...infer R extends Digit[]] ? R : []
type Split<T extends 1[]> = `${T["length"]}` extends `${infer Tens extends Digit}${infer Ones extends Digit}`
  ? [Tens, Ones] : [0, T["length"] & Digit]
type Finish<C extends Digit, S extends string> = C extends 0 ? S : `${C}${S}`
type Parse<S extends string> = CompareText<S, `${MaxSafeInteger}`> extends 1 ? number
  : S extends `${infer N extends number}` ? N : number

type Copies<T extends 1[], N extends 1[], Out extends 1[] = []> =
  N extends [1, ...infer R extends 1[]] ? Copies<T, R, [...Out, ...T]> : Out

// One decimal pass computes A × M + B. For addition, M defaults to one.
type Product<D extends Digit, M extends Digit> = M extends 1 ? Units[D] : Copies<Units[D], Units[M]>
type AddDigits<A extends Digit[], B extends Digit[], M extends Digit = 1, C extends Digit = 0, Out extends string = ""> =
  [A, B] extends [[], []] ? Parse<Finish<C, Out>>
  : Split<[...Product<Head<A>, M>, ...Units[Head<B>], ...Units[C]]> extends
    [infer Carry extends Digit, infer D extends Digit]
    ? AddDigits<Tail<A>, Tail<B>, M, Carry, `${D}${Out}`>
    : never

export type Add<A extends number, B extends number> = number extends A | B ? number
  : A extends 0 ? Exact<B> : B extends 0 ? Exact<A> : AddDigits<Digits<`${A}`>, Digits<`${B}`>>

// Read the multiplier left to right. Each digit D updates Acc to 10 × Acc + A × D.
type Times<A extends Digit[], B extends string, Acc extends number = 0> =
  number extends Acc ? number
  : B extends `${infer D extends Digit}${infer Rest}`
    ? AddDigits<A, Acc extends 0 ? [] : [0, ...Digits<`${Acc}`>], D> extends infer Next extends number
      ? Times<A, Rest, Next> : never
    : Acc

export type Multiply<A extends number, B extends number> = number extends A | B ? number
  : A extends 0 ? 0 : B extends 0 ? 0 : A extends 1 ? Exact<B> : B extends 1 ? Exact<A>
  : Times<Digits<`${A}`>, `${B}`>

// Legacy Tracked annotations exposed a tuple through the old maximum of
// 256. Build just those tuples by decimal place, preserving the exact shape.
type LegacyTally<S extends string, T extends 1[] = []> =
  S extends `${infer D extends Digit}${infer R}`
    ? LegacyTally<R, [...Copies<T, Types.TupleOf<10, 1>>, ...Units[D]]> : T

export type Tally<N extends number> = N extends Digit ? Units[N]
  : Compare<N, 256> extends -1 | 0 ? LegacyTally<`${N}`> : 1[] & { length: N }
