# Conversion bundle C08-effect-core-01 (C08-effect-core-01 (R6 ledger fixes 29 Nov))


---
<!-- file: api/packages/effect/Arbitrary.md -->

# packages/effect/Arbitrary → better-effect
Upstream purpose: Property-based testing support: a description of how to generate and shrink random values, derivation of generators from Schema, sampling, and a property checker with replay tokens.
Module disposition: out-of-scope → a property-based testing library used directly from the test runner; property bodies call `run(op, fakeDeps)` from `@better-effect/core` / `@better-effect/test`
Package fate: see package summary

## Exports (33)
| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `TypeId` | const | `not-needed` | nothing to write: delete the import | Runtime brand for a type better-effect does not have |
| `TypeId` | type | `not-needed` | nothing to write: delete the import | Runtime brand for a type better-effect does not have |
| `Arbitrary` | interface | `out-of-scope` | the generator type of your property-testing library, e.g. `pbt.Arbitrary<T>` | No own generator model (DL-03) |
| `SchemaOptions` | interface | `out-of-scope` | options of the validator's generator add-on | Depends on the validator |
| `ArrayOptions` | interface | `out-of-scope` | `pbt.array(item, { minLength, maxLength })` |  |
| `isArbitrary` | const | `not-needed` | nothing to write: the property-testing library types its own generators |  |
| `SampleOptions` | interface | `out-of-scope` | `pbt.sample(arb, { numRuns, seed })` |  |
| `GenerationDiagnostic` | type | `out-of-scope` | `await fc.assert(fc.property(arb, check), { verbose: true })` (fast-check prints the counterexample and shrink path) | Belongs to the generator implementation R-B: concrete replacement added (thin target). |
| `UnsupportedPatternDiagnostic` | interface | `out-of-scope` | warnings printed by the validator's generator add-on | Belongs to the generator implementation |
| `SampleError` | interface | `out-of-scope` | the "too many values discarded" error thrown by `pbt.assert` / `pbt.sample`; loosen the `filter` |  |
| `Replay` | type | `out-of-scope` | `pbt.assert(prop, { seed, path })` copied from the failure report | Replay is a library feature |
| `CheckOptions` | interface | `out-of-scope` | `pbt.assert(prop, { numRuns, seed, path })` |  |
| `GlobalOptions` | interface | `out-of-scope` | `pbt.configureGlobal({ numRuns: 200 })` in the test setup file | better-effect keeps no global state (G2 3.1); the test library may |
| `configureGlobal` | const | `out-of-scope` | `pbt.configureGlobal({ numRuns: 200 })` in the test setup file | better-effect keeps no global state (G2 3.1); the test library may |
| `ReturnedFalse` | interface | `out-of-scope` | `return false` from the property body; the library reports it |  |
| `PropertyError` | interface | `out-of-scope` | `const r = await run(op(x), deps); if (r.kind !== 'ok') throw new Error(r.error.name)` in the property body | A typed failure is visible as `Result` `{ ok: false, error }` |
| `PropertyFailure` | type | `out-of-scope` | `const details = await pbt.check(prop)`; inspect `details.failed`, `details.counterexample` | Run details belong to the library |
| `Passed` | interface | `out-of-scope` | `const details = await pbt.check(prop)`; inspect `details.failed`, `details.counterexample` | Run details belong to the library |
| `Falsified` | interface | `out-of-scope` | `const details = await pbt.check(prop)`; inspect `details.failed`, `details.counterexample` | Run details belong to the library |
| `Exhausted` | interface | `out-of-scope` | the "too many values discarded" error thrown by `pbt.assert` / `pbt.sample`; loosen the `filter` |  |
| `ReplayMismatch` | interface | `out-of-scope` | `const details = await pbt.check(prop)`; inspect `details.failed`, `details.counterexample` | Run details belong to the library |
| `CheckResult` | type | `out-of-scope` | `const details = await pbt.check(prop)`; inspect `details.failed`, `details.counterexample` | Run details belong to the library |
| `formatCheckFailure` | function | `out-of-scope` | `await pbt.assert(prop)` throws with the formatted counterexample; the test runner prints it |  |
| `schema` | function | `out-of-scope` | the generator add-on of your Standard Schema validator, e.g. `toArbitrary(UserSchema)` | Standard Schema v1 has no generation contract |
| `Constant` | function | `out-of-scope` | `pbt.constant(value)` |  |
| `array` | const | `out-of-scope` | `pbt.array(item)` |  |
| `map` | const | `out-of-scope` | `arb.map(f)` |  |
| `filter` | const | `out-of-scope` | `arb.filter(pred)` |  |
| `filterMap` | const | `out-of-scope` | `arb.map(f).filter((x) => x !== undefined)` |  |
| `flatMap` | const | `out-of-scope` | `arb.chain(f)` |  |
| `all` | function | `out-of-scope` | `pbt.record({ a: arbA, b: arbB })` / `pbt.tuple(arbA, arbB)` |  |
| `sampleEffect` | function | `out-of-scope` | `pbt.sample(arb, 10)` | Sampling is synchronous; no Op involved |
| `checkEffect` | function | `out-of-scope` | `await pbt.assert(pbt.asyncProperty(arb, async (x) => (await run(op(x), deps)).kind === 'ok'))` | An Op is a Promise-returning function (QG-03), so async properties work unchanged |

## You already have this
A random-value generator inside an async-control-flow library. We will pass; the test ecosystem has had this solved for years.

**The concept is gone; this is what you write instead (`not-needed`, 3)**

- `Arbitrary.TypeId` → nothing to write: delete the import
- `Arbitrary.isArbitrary` → nothing to write: the property-testing library types its own generators

**Not ours to ship; use this (`out-of-scope`, 30)**

- `Arbitrary.Arbitrary` → the generator type of your property-testing library, e.g. `pbt.Arbitrary<T>`
- `Arbitrary.SchemaOptions` → options of the validator's generator add-on
- `Arbitrary.ArrayOptions` → `pbt.array(item, { minLength, maxLength })`
- `Arbitrary.SampleOptions` → `pbt.sample(arb, { numRuns, seed })`
- `Arbitrary.GenerationDiagnostic`, `Arbitrary.UnsupportedPatternDiagnostic` → warnings printed by the validator's generator add-on
- `Arbitrary.SampleError`, `Arbitrary.Exhausted` → the "too many values discarded" error thrown by `pbt.assert` / `pbt.sample`; loosen the `filter`
- `Arbitrary.Replay` → `pbt.assert(prop, { seed, path })` copied from the failure report
- `Arbitrary.CheckOptions` → `pbt.assert(prop, { numRuns, seed, path })`
- `Arbitrary.GlobalOptions`, `Arbitrary.configureGlobal` → `pbt.configureGlobal({ numRuns: 200 })` in the test setup file
- `Arbitrary.ReturnedFalse` → `return false` from the property body; the library reports it
- `Arbitrary.PropertyError` → `const r = await run(op(x), deps); if (r.kind !== 'ok') throw new Error(r.error.name)` in the property body
- `Arbitrary.PropertyFailure`, `Arbitrary.Passed`, `Arbitrary.Falsified`, `Arbitrary.ReplayMismatch`, `Arbitrary.CheckResult` → `const details = await pbt.check(prop)`; inspect `details.failed`, `details.counterexample`
- `Arbitrary.formatCheckFailure` → `await pbt.assert(prop)` throws with the formatted counterexample; the test runner prints it
- `Arbitrary.schema` → the generator add-on of your Standard Schema validator, e.g. `toArbitrary(UserSchema)`
- `Arbitrary.Constant` → `pbt.constant(value)`
- `Arbitrary.array` → `pbt.array(item)`
- `Arbitrary.map` → `arb.map(f)`
- `Arbitrary.filter` → `arb.filter(pred)`
- `Arbitrary.filterMap` → `arb.map(f).filter((x) => x !== undefined)`
- `Arbitrary.flatMap` → `arb.chain(f)`
- `Arbitrary.all` → `pbt.record({ a: arbA, b: arbB })` / `pbt.tuple(arbA, arbB)`
- `Arbitrary.sampleEffect` → `pbt.sample(arb, 10)`
- `Arbitrary.checkEffect` → `await pbt.assert(pbt.asyncProperty(arb, async (x) => (await run(op(x), deps)).kind === 'ok'))`

## Use these instead
Random data generation, now available in your effect system. Or in the library that does only that, and does it well.

- [fast-check](https://www.npmjs.com/package/fast-check): Property-based testing with shrinking and replay. Async properties take any Promise-returning function, so `run(op, deps)` drops straight in; MIT.
- [@fast-check/vitest](https://www.npmjs.com/package/@fast-check/vitest): `test.prop` bindings for the Vitest runner. Keeps properties next to ordinary tests; no better-effect glue needed.

## Notes and gaps
- better-effect has no generator/shrinker of its own (DL-03: standards and ecosystem over own implementations). An async property is just `async (input) => (await run(op(input), deps)).kind === 'ok'`, so no recipe package is required.
- Snippets use `pbt` as a stand-in name for whichever property-testing library the project uses; method names follow the common shape of such libraries and must be checked against the chosen one.
- Schema-derived generators depend on the chosen Standard Schema validator; several validators have companion generator packages. Standard Schema v1 itself has no generation contract, so this cannot be offered generically by `@better-effect/schema`.
- Possible follow-up (not proposed now): a recipe page in `@better-effect/test` docs showing property tests over Ops with `fakeClock`.

---
<!-- file: api/packages/effect/Array.md -->

# packages/effect/Array → better-effect
Upstream purpose: A large toolbox for working with (readonly, possibly non-empty) arrays: constructors, slicing, searching, sorting, set operations, grouping, Option/Result-aware filters and a do-notation.
Module disposition: platform → native `Array.prototype` methods (ES2023 copying methods, ES2025 iterator helpers and Set methods), `Object.groupBy`, spread and destructuring
Package fate: see package summary

## Exports (138)
| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Array` | const | `platform` | global `Array` | Re-export of the built-in constructor |
| `ReadonlyArrayTypeLambda` | interface | `not-needed` | nothing to write: delete the import; `readonly T[]` needs no type lambda | No HKT encoding (design stance) |
| `NonEmptyReadonlyArray` | type | `platform` | TS tuple type `readonly [T, ...T[]]` | Local alias if a team wants the name |
| `NonEmptyArray` | type | `platform` | TS tuple type `[T, ...T[]]` | Local alias if wanted |
| `make` | const | `platform` | array literal `[a, b, c]` |  |
| `allocate` | const | `platform` | `new Array<T \| undefined>(n)` |  |
| `makeBy` | const | `platform` | `Array.from({ length: n }, (_, i) => f(i))` |  |
| `range` | const | `platform` | `Array.from({ length: end - start + 1 }, (_, i) => start + i)` |  |
| `replicate` | const | `platform` | `Array.from({ length: n }, () => value)` |  |
| `fromIterable` | const | `platform` | `Array.from(iterable)` or `[...iterable]` |  |
| `ensure` | const | `platform` | `Array.isArray(x) ? x : [x]` |  |
| `fromRecord` | const | `platform` | `Object.entries(record)` |  |
| `fromOption` | const | `platform` | `value == null ? [] : [value]` | No Option type; absence is `undefined` |
| `match` | const | `platform` | `if (a.length === 0) … else …` with destructuring (`const [head, ...tail] = a`, `a.at(-1)`) | A plain branch replaces the matcher object |
| `matchLeft` | const | `platform` | `if (a.length === 0) … else …` with destructuring (`const [head, ...tail] = a`, `a.at(-1)`) | A plain branch replaces the matcher object |
| `matchRight` | const | `platform` | `if (a.length === 0) … else …` with destructuring (`const [head, ...tail] = a`, `a.at(-1)`) | A plain branch replaces the matcher object |
| `prepend` | const | `platform` | `[x, ...a]` |  |
| `prependAll` | const | `platform` | `[...b, ...a]` |  |
| `append` | const | `platform` | `[...a, x]` |  |
| `appendAll` | const | `platform` | `a.concat(b)` |  |
| `scan` | const | `platform` | `for…of` loop pushing each running accumulator (reverse iteration for the right variant) | No built-in running fold; three lines |
| `scanRight` | const | `platform` | `for…of` loop pushing each running accumulator (reverse iteration for the right variant) | No built-in running fold; three lines |
| `isArray` | const | `platform` | `Array.isArray(x)` |  |
| `isArrayEmpty` | const | `platform` | `a.length === 0` |  |
| `isReadonlyArrayEmpty` | const | `platform` | `a.length === 0` |  |
| `isArrayNonEmpty` | const | `platform` | `a.length > 0` | For type narrowing to a non-empty tuple write a local type guard |
| `isReadonlyArrayNonEmpty` | const | `platform` | `a.length > 0` | For type narrowing to a non-empty tuple write a local type guard |
| `length` | const | `platform` | `a.length` |  |
| `isCanonicalArrayIndex` | function | `not-needed` | `String(Number(key) >>> 0) === key` if you ever need it (you will not) | Internal helper for upstream index handling; no caller in better-effect |
| `isOutOfBounds` | function | `platform` | `i < 0 \|\| i >= a.length` |  |
| `get` | const | `platform` | `a.at(i)` / `a[i]` (typed `T \| undefined` under `noUncheckedIndexedAccess`) |  |
| `getUnsafe` | const | `platform` | `a[i]!` | Non-null assertion makes the risk visible |
| `unprepend` | const | `platform` | `const [head, ...tail] = a` |  |
| `unappend` | const | `platform` | `[a.slice(0, -1), a.at(-1)]` |  |
| `head` | const | `platform` | `a[0]` / `a.at(0)` |  |
| `headNonEmpty` | const | `platform` | `a[0]` / `a.at(0)` |  |
| `last` | const | `platform` | `a.at(-1)` |  |
| `lastNonEmpty` | const | `platform` | `a.at(-1)` |  |
| `tail` | function | `platform` | `a.slice(1)` |  |
| `tailNonEmpty` | const | `platform` | `a.slice(1)` |  |
| `init` | function | `platform` | `a.slice(0, -1)` |  |
| `initNonEmpty` | const | `platform` | `a.slice(0, -1)` |  |
| `take` | const | `platform` | `a.slice(0, n)` (lazy: `a.values().take(n)`) |  |
| `takeRight` | const | `platform` | `n > 0 ? a.slice(-n) : []` | `slice(-0)` returns the whole array, hence the guard |
| `takeWhile` | const | `platform` | `a.slice(0, i)` where `i = a.findIndex((x) => !pred(x))` (−1 means all) |  |
| `takeWhileFilter` | const | `platform` | `for…of` loop with `break` | Upstream `Filter` type does not exist here |
| `span` | const | `platform` | `findIndex` + two `slice` calls |  |
| `drop` | const | `platform` | `a.slice(n)` (lazy: `a.values().drop(n)`) |  |
| `dropRight` | const | `platform` | `a.slice(0, Math.max(0, a.length - n))` |  |
| `dropWhile` | const | `platform` | `a.slice(i)` where `i = a.findIndex((x) => !pred(x))` (−1 means empty) |  |
| `dropWhileFilter` | const | `platform` | `for…of` loop with `break` | Upstream `Filter` type does not exist here |
| `findFirstIndex` | const | `platform` | `a.findIndex(pred)` | Returns −1 instead of an Option |
| `findLastIndex` | const | `platform` | `a.findLastIndex(pred)` | Returns −1 instead of an Option |
| `findFirst` | const | `platform` | `a.find(pred)` |  |
| `findFirstWithIndex` | const | `platform` | `a.entries().find(([, x]) => pred(x))` | Iterator helpers (ES2025) |
| `findLast` | const | `platform` | `a.findLast(pred)` |  |
| `insertAt` | const | `platform` | `a.toSpliced(i, 0, x)` | Out-of-range index is the caller's check |
| `replace` | const | `platform` | `a.with(i, x)` | Throws `RangeError` when out of range |
| `modify` | const | `platform` | `a.with(i, f(a[i]))` |  |
| `remove` | const | `platform` | `a.toSpliced(i, 1)` |  |
| `reverse` | const | `platform` | `a.toReversed()` |  |
| `sort` | const | `platform` | `a.toSorted(compare)` |  |
| `sortWith` | const | `platform` | `a.toSorted((x, y) => compare(f(x), f(y)))` |  |
| `sortBy` | const | `platform` | `a.toSorted((x, y) => c1(x, y) \|\| c2(x, y))` | Comparators chain with `\|\|` |
| `zip` | const | `platform` | `a.slice(0, b.length).map((x, i) => [x, b[i]] as const)` |  |
| `zipWith` | const | `platform` | `a.slice(0, b.length).map((x, i) => f(x, b[i]))` |  |
| `unzip` | const | `platform` | `[pairs.map((p) => p[0]), pairs.map((p) => p[1])]` |  |
| `intersperse` | const | `platform` | `a.flatMap((x, i) => (i === 0 ? [x] : [sep, x]))` |  |
| `modifyHeadNonEmpty` | const | `platform` | `a.with(0, f(a[0]))` |  |
| `setHeadNonEmpty` | const | `platform` | `a.with(0, x)` |  |
| `modifyLastNonEmpty` | const | `platform` | `a.with(-1, f(a.at(-1)))` |  |
| `setLastNonEmpty` | const | `platform` | `a.with(-1, x)` |  |
| `rotate` | const | `platform` | `[...a.slice(k), ...a.slice(0, k)]` with `k` normalised by `a.length` |  |
| `containsWith` | const | `platform` | `a.some((y) => eq(x, y))` |  |
| `contains` | const | `platform` | `a.includes(x)` | SameValueZero, not structural equality |
| `chop` | const | `out-of-scope` | local loop or a collection-utility library | Rare; no built-in |
| `splitAt` | const | `platform` | `[a.slice(0, n), a.slice(n)]` |  |
| `splitAtNonEmpty` | const | `platform` | `[a.slice(0, n), a.slice(n)]` |  |
| `split` | const | `out-of-scope` | local helper or a collection-utility library (split into n parts) | No built-in |
| `splitWhere` | const | `platform` | `findIndex` + two `slice` calls |  |
| `copy` | const | `platform` | `a.slice()` or `[...a]` |  |
| `pad` | const | `platform` | `Array.from({ length: n }, (_, i) => (i < a.length ? a[i] : fill))` |  |
| `chunksOf` | const | `out-of-scope` | local helper or a collection-utility library (`chunk`) | No built-in; `@better-effect/stream` covers the streaming case with its batching operator |
| `window` | const | `out-of-scope` | local helper or a collection-utility library (sliding window) | No built-in |
| `groupWith` | const | `out-of-scope` | local loop or a collection-utility library (group adjacent) | No built-in for adjacent grouping |
| `group` | const | `out-of-scope` | local loop or a collection-utility library (group adjacent) | No built-in for adjacent grouping |
| `groupBy` | const | `platform` | `Object.groupBy(a, key)` or `Map.groupBy(a, key)` |  |
| `unionWith` | const | `platform` | `[...a, ...b.filter((y) => !a.some((x) => eq(x, y)))]` |  |
| `union` | const | `platform` | `[...new Set(a).union(new Set(b))]` | ES2025 Set methods |
| `intersectionWith` | const | `platform` | `a.filter((x) => b.some((y) => eq(x, y)))` |  |
| `intersection` | const | `platform` | `[...new Set(a).intersection(new Set(b))]` | ES2025 Set methods |
| `differenceWith` | const | `platform` | `a.filter((x) => !b.some((y) => eq(x, y)))` |  |
| `difference` | const | `platform` | `[...new Set(a).difference(new Set(b))]` | ES2025 Set methods |
| `empty` | const | `platform` | `[]` |  |
| `of` | const | `platform` | `[x]` |  |
| `ReadonlyArray` | namespace | `not-needed` | `readonly T[]` and `T[number]` for the element type | Namespace of type-level helpers for the upstream API (`Infer`, `With`, …) |
| `map` | const | `platform` | `a.map(f)` |  |
| `flatMap` | const | `platform` | `a.flatMap(f)` | The CC-08 naming ban concerns Op combinators, not the built-in array method |
| `flatten` | const | `platform` | `a.flat()` |  |
| `getSomes` | const | `platform` | `a.filter((x) => x != null)` | No Option; absent is `undefined` |
| `getFailures` | const | `platform` | `results.flatMap((r) => (r.kind === 'ok' ? [] : [r.error]))` | Uses `Result` from `@better-effect/core` |
| `getSuccesses` | const | `platform` | `results.flatMap((r) => (r.kind === 'ok' ? [r.value] : []))` | Uses `Result` from `@better-effect/core` |
| `filterMap` | const | `platform` | `a.flatMap((x) => (keep(x) ? [f(x)] : []))` |  |
| `filter` | const | `platform` | `a.filter(pred)` |  |
| `partition` | const | `platform` | two `filter` calls, or `Object.groupBy(a, (x) => (pred(x) ? 'pass' : 'fail'))` |  |
| `separate` | const | `platform` | `getFailures` + `getSuccesses` idioms above |  |
| `reduce` | const | `platform` | `a.reduce(f, init)` |  |
| `reduceRight` | const | `platform` | `a.reduceRight(f, init)` |  |
| `liftPredicate` | const | `not-needed` | inline branch: `(x) => (pred(x) ? [x] : [])` or `(x) => f(x) ?? []` | Lifting into Option/Result containers disappears with Option; write the branch inline |
| `liftOption` | const | `not-needed` | inline branch: `(x) => (pred(x) ? [x] : [])` or `(x) => f(x) ?? []` | Lifting into Option/Result containers disappears with Option; write the branch inline |
| `fromNullishOr` | const | `platform` | `x == null ? [] : [x]` |  |
| `liftNullishOr` | const | `not-needed` | inline branch: `(x) => (pred(x) ? [x] : [])` or `(x) => f(x) ?? []` | Lifting into Option/Result containers disappears with Option; write the branch inline |
| `flatMapNullishOr` | const | `platform` | `a.flatMap((x) => f(x) ?? [])` |  |
| `liftResult` | const | `not-needed` | inline branch: `(x) => (pred(x) ? [x] : [])` or `(x) => f(x) ?? []` | Lifting into Option/Result containers disappears with Option; write the branch inline |
| `every` | const | `platform` | `a.every(pred)` |  |
| `some` | const | `platform` | `a.some(pred)` |  |
| `extend` | const | `not-needed` | `a.map((_, i) => f(a.slice(i)))` | Comonad-style suffix mapping; no use in application code (RC-4) |
| `min` | const | `platform` | `a.reduce((m, x) => (compare(x, m) < 0 ? x : m))`; numbers: `Math.min(...a)` |  |
| `max` | const | `platform` | `a.reduce((m, x) => (compare(x, m) > 0 ? x : m))`; numbers: `Math.max(...a)` |  |
| `unfold` | const | `platform` | generator function + `Array.from(gen(seed))` |  |
| `makeOrder` | const | `not-needed` | `(x, y) => { for (let i = 0; i < Math.min(x.length, y.length); i++) { const c = cmp(x[i], y[i]); if (c) return c } return x.length - y.length }` | No `Order` type; write a comparator for the specific case |
| `makeEquivalence` | const | `platform` | `a.length === b.length && a.every((x, i) => eq(x, b[i]))` |  |
| `forEach` | const | `platform` | `for (const x of a) …` / `a.forEach(f)` |  |
| `dedupeWith` | const | `platform` | `a.filter((x, i) => a.findIndex((y) => eq(x, y)) === i)` |  |
| `dedupe` | const | `platform` | `[...new Set(a)]` | Reference/primitive equality, not structural |
| `dedupeAdjacentWith` | const | `platform` | `a.filter((x, i) => i === 0 \|\| !eq(a[i - 1], x))` |  |
| `dedupeAdjacent` | const | `platform` | `a.filter((x, i) => i === 0 \|\| a[i - 1] !== x)` |  |
| `join` | const | `platform` | `a.join(sep)` |  |
| `mapAccum` | const | `platform` | `for…of` loop with a local state variable |  |
| `cartesianWith` | const | `platform` | `a.flatMap((x) => b.map((y) => f(x, y)))` |  |
| `cartesian` | const | `platform` | `a.flatMap((x) => b.map((y) => [x, y] as const))` |  |
| `Do` | const | `not-needed` | `for (const x of xs) for (const y of ys) out.push({ x, y })` or `xs.flatMap((x) => ys.map((y) => ({ x, y })))` | Do-notation for arrays; nested `for…of` loops or `flatMap` read better (RC-4) |
| `bind` | const | `not-needed` | `for (const x of xs) for (const y of ys) out.push({ x, y })` or `xs.flatMap((x) => ys.map((y) => ({ x, y })))` | Do-notation for arrays; nested `for…of` loops or `flatMap` read better (RC-4) |
| `bindTo` | const | `not-needed` | `for (const x of xs) for (const y of ys) out.push({ x, y })` or `xs.flatMap((x) => ys.map((y) => ({ x, y })))` | Do-notation for arrays; nested `for…of` loops or `flatMap` read better (RC-4) |
| `let` | re-export | `not-needed` | `for (const x of xs) for (const y of ys) out.push({ x, y })` or `xs.flatMap((x) => ys.map((y) => ({ x, y })))` | Do-notation for arrays; nested `for…of` loops or `flatMap` read better (RC-4) |
| `getReadonlyReducerConcat` | function | `not-needed` | `arrays.flat()` / `a.concat(b)` | No Reducer/Combiner type classes; `a.concat(b)` / `arrays.flat()` |
| `makeReducerConcat` | function | `not-needed` | `arrays.flat()` / `a.concat(b)` | No Reducer/Combiner type classes; `a.concat(b)` / `arrays.flat()` |
| `countBy` | const | `platform` | `a.filter(pred).length` |  |

## You already have this
One hundred and thirty-eight functions, of which the language already ships about one hundred and seventeen.

**Built into the language or runtime (`platform`, 117)**

- `Array.Array` → global `Array`
- `Array.NonEmptyReadonlyArray` → TS tuple type `readonly [T, ...T[]]`
- `Array.NonEmptyArray` → TS tuple type `[T, ...T[]]`
- `Array.make` → array literal `[a, b, c]`
- `Array.allocate` → `new Array<T | undefined>(n)`
- `Array.makeBy` → `Array.from({ length: n }, (_, i) => f(i))`
- `Array.range` → `Array.from({ length: end - start + 1 }, (_, i) => start + i)`
- `Array.replicate` → `Array.from({ length: n }, () => value)`
- `Array.fromIterable` → `Array.from(iterable)` or `[...iterable]`
- `Array.ensure` → `Array.isArray(x) ? x : [x]`
- `Array.fromRecord` → `Object.entries(record)`
- `Array.fromOption` → `value == null ? [] : [value]`
- `Array.match`, `Array.matchLeft`, `Array.matchRight` → `if (a.length === 0) … else …` with destructuring (`const [head, ...tail] = a`, `a.at(-1)`)
- `Array.prepend` → `[x, ...a]`
- `Array.prependAll` → `[...b, ...a]`
- `Array.append` → `[...a, x]`
- `Array.appendAll` → `a.concat(b)`
- `Array.scan`, `Array.scanRight` → `for…of` loop pushing each running accumulator (reverse iteration for the right variant)
- `Array.isArray` → `Array.isArray(x)`
- `Array.isArrayEmpty`, `Array.isReadonlyArrayEmpty` → `a.length === 0`
- `Array.isArrayNonEmpty`, `Array.isReadonlyArrayNonEmpty` → `a.length > 0`
- `Array.length` → `a.length`
- `Array.isOutOfBounds` → `i < 0 || i >= a.length`
- `Array.get` → `a.at(i)` / `a[i]` (typed `T | undefined` under `noUncheckedIndexedAccess`)
- `Array.getUnsafe` → `a[i]!`
- `Array.unprepend` → `const [head, ...tail] = a`
- `Array.unappend` → `[a.slice(0, -1), a.at(-1)]`
- `Array.head`, `Array.headNonEmpty` → `a[0]` / `a.at(0)`
- `Array.last`, `Array.lastNonEmpty` → `a.at(-1)`
- `Array.tail`, `Array.tailNonEmpty` → `a.slice(1)`
- `Array.init`, `Array.initNonEmpty` → `a.slice(0, -1)`
- `Array.take` → `a.slice(0, n)` (lazy: `a.values().take(n)`)
- `Array.takeRight` → `n > 0 ? a.slice(-n) : []`
- `Array.takeWhile` → `a.slice(0, i)` where `i = a.findIndex((x) => !pred(x))` (−1 means all)
- `Array.takeWhileFilter`, `Array.dropWhileFilter` → `for…of` loop with `break`
- `Array.span`, `Array.splitWhere` → `findIndex` + two `slice` calls
- `Array.drop` → `a.slice(n)` (lazy: `a.values().drop(n)`)
- `Array.dropRight` → `a.slice(0, Math.max(0, a.length - n))`
- `Array.dropWhile` → `a.slice(i)` where `i = a.findIndex((x) => !pred(x))` (−1 means empty)
- `Array.findFirstIndex` → `a.findIndex(pred)`
- `Array.findLastIndex` → `a.findLastIndex(pred)`
- `Array.findFirst` → `a.find(pred)`
- `Array.findFirstWithIndex` → `a.entries().find(([, x]) => pred(x))`
- `Array.findLast` → `a.findLast(pred)`
- `Array.insertAt` → `a.toSpliced(i, 0, x)`
- `Array.replace` → `a.with(i, x)`
- `Array.modify` → `a.with(i, f(a[i]))`
- `Array.remove` → `a.toSpliced(i, 1)`
- `Array.reverse` → `a.toReversed()`
- `Array.sort` → `a.toSorted(compare)`
- `Array.sortWith` → `a.toSorted((x, y) => compare(f(x), f(y)))`
- `Array.sortBy` → `a.toSorted((x, y) => c1(x, y) || c2(x, y))`
- `Array.zip` → `a.slice(0, b.length).map((x, i) => [x, b[i]] as const)`
- `Array.zipWith` → `a.slice(0, b.length).map((x, i) => f(x, b[i]))`
- `Array.unzip` → `[pairs.map((p) => p[0]), pairs.map((p) => p[1])]`
- `Array.intersperse` → `a.flatMap((x, i) => (i === 0 ? [x] : [sep, x]))`
- `Array.modifyHeadNonEmpty` → `a.with(0, f(a[0]))`
- `Array.setHeadNonEmpty` → `a.with(0, x)`
- `Array.modifyLastNonEmpty` → `a.with(-1, f(a.at(-1)))`
- `Array.setLastNonEmpty` → `a.with(-1, x)`
- `Array.rotate` → `[...a.slice(k), ...a.slice(0, k)]` with `k` normalised by `a.length`
- `Array.containsWith` → `a.some((y) => eq(x, y))`
- `Array.contains` → `a.includes(x)`
- `Array.splitAt`, `Array.splitAtNonEmpty` → `[a.slice(0, n), a.slice(n)]`
- `Array.copy` → `a.slice()` or `[...a]`
- `Array.pad` → `Array.from({ length: n }, (_, i) => (i < a.length ? a[i] : fill))`
- `Array.groupBy` → `Object.groupBy(a, key)` or `Map.groupBy(a, key)`
- `Array.unionWith` → `[...a, ...b.filter((y) => !a.some((x) => eq(x, y)))]`
- `Array.union` → `[...new Set(a).union(new Set(b))]`
- `Array.intersectionWith` → `a.filter((x) => b.some((y) => eq(x, y)))`
- `Array.intersection` → `[...new Set(a).intersection(new Set(b))]`
- `Array.differenceWith` → `a.filter((x) => !b.some((y) => eq(x, y)))`
- `Array.difference` → `[...new Set(a).difference(new Set(b))]`
- `Array.empty` → `[]`
- `Array.of` → `[x]`
- `Array.map` → `a.map(f)`
- `Array.flatMap` → `a.flatMap(f)`
- `Array.flatten` → `a.flat()`
- `Array.getSomes` → `a.filter((x) => x != null)`
- `Array.getFailures` → `results.flatMap((r) => (r.kind === 'ok' ? [] : [r.error]))`
- `Array.getSuccesses` → `results.flatMap((r) => (r.kind === 'ok' ? [r.value] : []))`
- `Array.filterMap` → `a.flatMap((x) => (keep(x) ? [f(x)] : []))`
- `Array.filter` → `a.filter(pred)`
- `Array.partition` → two `filter` calls, or `Object.groupBy(a, (x) => (pred(x) ? 'pass' : 'fail'))`
- `Array.separate` → `getFailures` + `getSuccesses` idioms above
- `Array.reduce` → `a.reduce(f, init)`
- `Array.reduceRight` → `a.reduceRight(f, init)`
- `Array.fromNullishOr` → `x == null ? [] : [x]`
- `Array.flatMapNullishOr` → `a.flatMap((x) => f(x) ?? [])`
- `Array.every` → `a.every(pred)`
- `Array.some` → `a.some(pred)`
- `Array.min` → `a.reduce((m, x) => (compare(x, m) < 0 ? x : m))`; numbers: `Math.min(...a)`
- `Array.max` → `a.reduce((m, x) => (compare(x, m) > 0 ? x : m))`; numbers: `Math.max(...a)`
- `Array.unfold` → generator function + `Array.from(gen(seed))`
- `Array.makeEquivalence` → `a.length === b.length && a.every((x, i) => eq(x, b[i]))`
- `Array.forEach` → `for (const x of a) …` / `a.forEach(f)`
- `Array.dedupeWith` → `a.filter((x, i) => a.findIndex((y) => eq(x, y)) === i)`
- `Array.dedupe` → `[...new Set(a)]`
- `Array.dedupeAdjacentWith` → `a.filter((x, i) => i === 0 || !eq(a[i - 1], x))`
- `Array.dedupeAdjacent` → `a.filter((x, i) => i === 0 || a[i - 1] !== x)`
- `Array.join` → `a.join(sep)`
- `Array.mapAccum` → `for…of` loop with a local state variable
- `Array.cartesianWith` → `a.flatMap((x) => b.map((y) => f(x, y)))`
- `Array.cartesian` → `a.flatMap((x) => b.map((y) => [x, y] as const))`
- `Array.countBy` → `a.filter(pred).length`

**The concept is gone; this is what you write instead (`not-needed`, 15)**

- `Array.ReadonlyArrayTypeLambda` → nothing to write: delete the import; `readonly T[]` needs no type lambda
- `Array.isCanonicalArrayIndex` → `String(Number(key) >>> 0) === key` if you ever need it (you will not)
- `Array.ReadonlyArray` → `readonly T[]` and `T[number]` for the element type
- `Array.liftPredicate`, `Array.liftOption`, `Array.liftNullishOr`, `Array.liftResult` → inline branch: `(x) => (pred(x) ? [x] : [])` or `(x) => f(x) ?? []`
- `Array.extend` → `a.map((_, i) => f(a.slice(i)))`
- `Array.makeOrder` → `(x, y) => { for (let i = 0; i < Math.min(x.length, y.length); i++) { const c = cmp(x[i], y[i]); if (c) return c } return x.length - y.length }`
- `Array.Do`, `Array.bind`, `Array.bindTo`, `Array.let` → `for (const x of xs) for (const y of ys) out.push({ x, y })` or `xs.flatMap((x) => ys.map((y) => ({ x, y })))`
- `Array.getReadonlyReducerConcat`, `Array.makeReducerConcat` → `arrays.flat()` / `a.concat(b)`

**Not ours to ship; use this (`out-of-scope`, 6)**

- `Array.chop` → local loop or a collection-utility library
- `Array.split` → local helper or a collection-utility library (split into n parts)
- `Array.chunksOf` → local helper or a collection-utility library (`chunk`)
- `Array.window` → local helper or a collection-utility library (sliding window)
- `Array.groupWith`, `Array.group` → local loop or a collection-utility library (group adjacent)

## Use these instead
Before installing anything, check whether `Array.prototype` learned the trick while you were not looking. It usually did.

- Nothing to install: `toSorted`, `toSpliced`, `with`, `at`, `findLast`, `Object.groupBy`, Set methods and iterator helpers cover 117 of 138 exports.
- [es-toolkit](https://www.npmjs.com/package/es-toolkit): Small, tree-shakeable collection helpers (`chunk`, `zip`, `windowed`, `uniqBy`). Plain functions on plain arrays, no wrapper types; MIT.
- [remeda](https://www.npmjs.com/package/remeda): Typed collection helpers with good non-empty-array inference. For teams that liked the upstream type precision; plain data in and out; MIT.

## Notes and gaps
- Stance: better-effect ships no collection library (RC-3, DL-03). Rows marked `platform` name the built-in or a one-expression idiom. Rows marked `out-of-scope` have no built-in and are longer than one expression; teams take them from a general collection-utility library or write a local helper.
- Functions that return `Option` upstream return `T | undefined` here (`find`, `at`, `findLast`); with `noUncheckedIndexedAccess` the compiler forces the check.
- Custom equality (`*With` variants) takes a plain `(a, b) => boolean`; custom ordering takes a plain comparator `(a, b) => number`. There is no `Equivalence` or `Order` type (see Equivalence module).
- Design question for the main session (not blocking, recorded here rather than as `open` rows): should the docs carry a single "Effect Array → native" cheat sheet generated from this table for the Effect → be codemod (`@better-effect/cli`)? The codemod needs exactly this mapping.

---
<!-- file: api/packages/effect/BigDecimal.md -->

# packages/effect/BigDecimal → better-effect
Upstream purpose: Arbitrary-precision decimal numbers (bigint value plus scale) with arithmetic, comparison, rounding, parsing and formatting, for money-like calculations without floating-point error.
Module disposition: out-of-scope → an arbitrary-precision decimal library chosen by the application, or integer minor units in `bigint`; better-effect ships no numeric types
Package fate: see package summary

## Exports (48)
| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `BigDecimal` | interface | `out-of-scope` | `type Cents = bigint` (minor units) or the decimal type `D` of your decimal library | No numeric data types in better-effect (RC-3) |
| `isBigDecimal` | const | `out-of-scope` | `typeof x === 'bigint'` or `x instanceof D` |  |
| `make` | const | `out-of-scope` | `1999n` (cents) or `new D('19.99')` |  |
| `makeNormalizedUnsafe` | const | `out-of-scope` | nothing to write with minor units (the scale is fixed by the currency); `d.decimalPlaces()` in a decimal library | Representation detail of the upstream type |
| `normalize` | const | `out-of-scope` | nothing to write with minor units (the scale is fixed by the currency); `d.decimalPlaces()` in a decimal library | Representation detail of the upstream type |
| `scale` | const | `out-of-scope` | nothing to write with minor units (the scale is fixed by the currency); `d.decimalPlaces()` in a decimal library | Representation detail of the upstream type |
| `sum` | const | `out-of-scope` | `a + b` (bigint) or `a.plus(b)` |  |
| `sumAll` | const | `out-of-scope` | `xs.reduce((a, b) => a + b, 0n)` |  |
| `multiply` | const | `out-of-scope` | `a * b` (bigint) or `a.times(b)` |  |
| `multiplyAll` | const | `out-of-scope` | `xs.reduce((a, b) => a * b, 1n)` |  |
| `subtract` | const | `out-of-scope` | `a - b` (bigint) or `a.minus(b)` |  |
| `roundTerminal` | const | `out-of-scope` | `d.toDecimalPlaces(2, mode)` in a decimal library; for display only: `new Intl.NumberFormat(locale, { maximumFractionDigits: 2, roundingMode: 'halfEven' }).format(x)` |  |
| `divide` | const | `out-of-scope` | `b === 0n ? undefined : a / b` (bigint, truncating) or `a.div(b)` | Guard replaces the Option result |
| `divideUnsafe` | const | `out-of-scope` | `a / b` (throws `RangeError` on `0n`) |  |
| `Order` | const | `out-of-scope` | `(a, b) => (a < b ? -1 : a > b ? 1 : 0)` (bigint) or `(a, b) => a.cmp(b)` | No `Order` type here |
| `isLessThan` | const | `out-of-scope` | `a < b`, `a <= b`, `a > b`, `a >= b` (bigint) or `a.lt(b)` and friends |  |
| `isLessThanOrEqualTo` | const | `out-of-scope` | `a < b`, `a <= b`, `a > b`, `a >= b` (bigint) or `a.lt(b)` and friends |  |
| `isGreaterThan` | const | `out-of-scope` | `a < b`, `a <= b`, `a > b`, `a >= b` (bigint) or `a.lt(b)` and friends |  |
| `isGreaterThanOrEqualTo` | const | `out-of-scope` | `a < b`, `a <= b`, `a > b`, `a >= b` (bigint) or `a.lt(b)` and friends |  |
| `between` | const | `out-of-scope` | `min <= a && a <= max` |  |
| `clamp` | const | `out-of-scope` | `a < min ? min : a > max ? max : a` |  |
| `min` | const | `out-of-scope` | `a < b ? a : b` |  |
| `max` | const | `out-of-scope` | `a > b ? a : b` |  |
| `sign` | const | `out-of-scope` | `a > 0n ? 1 : a < 0n ? -1 : 0` |  |
| `abs` | const | `out-of-scope` | `a < 0n ? -a : a` or `a.abs()` |  |
| `negate` | const | `out-of-scope` | `-a` |  |
| `remainder` | const | `out-of-scope` | `a % b` (bigint) or `a.mod(b)` |  |
| `remainderUnsafe` | const | `out-of-scope` | `a % b` (bigint) or `a.mod(b)` |  |
| `Equivalence` | const | `out-of-scope` | `a === b` (bigint) or `a.eq(b)` | No `Equivalence` type here |
| `equals` | const | `out-of-scope` | `a === b` (bigint) or `a.eq(b)` | No `Equivalence` type here |
| `fromBigInt` | const | `out-of-scope` | the bigint itself, or `new D(n.toString())` |  |
| `fromNumberUnsafe` | const | `out-of-scope` | `BigInt(Math.round(amount * 100))` or `new D(String(amount))` | Safe/unsafe pairs collapse: parse once at the boundary (DL-04) |
| `fromNumber` | const | `out-of-scope` | `BigInt(Math.round(amount * 100))` or `new D(String(amount))` | Safe/unsafe pairs collapse: parse once at the boundary (DL-04) |
| `fromString` | const | `out-of-scope` | validate at the boundary with the Standard Schema validator, then `new D(text)` |  |
| `fromStringUnsafe` | const | `out-of-scope` | validate at the boundary with the Standard Schema validator, then `new D(text)` |  |
| `format` | const | `out-of-scope` | `new Intl.NumberFormat(locale, { style: 'currency', currency }).format(Number(cents) / 100)` or `d.toString()` | `Intl.NumberFormat.format` also accepts decimal strings without precision loss |
| `toExponential` | const | `out-of-scope` | `d.toExponential()` or `new Intl.NumberFormat(locale, { notation: 'scientific' }).format(text)` |  |
| `toNumberUnsafe` | const | `out-of-scope` | `Number(d.toString())` | Lossy by nature |
| `isInteger` | const | `out-of-scope` | `cents % 100n === 0n` or `d.isInteger()` |  |
| `isZero` | const | `out-of-scope` | `a === 0n` |  |
| `isNegative` | const | `out-of-scope` | `a < 0n` |  |
| `isPositive` | const | `out-of-scope` | `a > 0n` |  |
| `RoundingMode` | type | `out-of-scope` | `Intl.NumberFormatOptions['roundingMode']` (`'ceil' \| 'floor' \| 'halfEven' \| …`) or the library's rounding constant |  |
| `round` | const | `out-of-scope` | `d.toDecimalPlaces(2, mode)` in a decimal library; for display only: `new Intl.NumberFormat(locale, { maximumFractionDigits: 2, roundingMode: 'halfEven' }).format(x)` |  |
| `truncate` | const | `out-of-scope` | `d.toDecimalPlaces(2, mode)` in a decimal library; for display only: `new Intl.NumberFormat(locale, { maximumFractionDigits: 2, roundingMode: 'halfEven' }).format(x)` |  |
| `ceil` | const | `out-of-scope` | `d.toDecimalPlaces(2, mode)` in a decimal library; for display only: `new Intl.NumberFormat(locale, { maximumFractionDigits: 2, roundingMode: 'halfEven' }).format(x)` |  |
| `digitAt` | const | `out-of-scope` | `d.toFixed(scale).at(index)` on the decimal string |  |
| `floor` | const | `out-of-scope` | `d.toDecimalPlaces(2, mode)` in a decimal library; for display only: `new Intl.NumberFormat(locale, { maximumFractionDigits: 2, roundingMode: 'halfEven' }).format(x)` |  |

## You already have this
Decimal arithmetic, bundled with your retry logic. One of these does not belong in the same package.

**Not ours to ship; use this (`out-of-scope`, 48)**

- `BigDecimal.BigDecimal` → `type Cents = bigint` (minor units) or the decimal type `D` of your decimal library
- `BigDecimal.isBigDecimal` → `typeof x === 'bigint'` or `x instanceof D`
- `BigDecimal.make` → `1999n` (cents) or `new D('19.99')`
- `BigDecimal.makeNormalizedUnsafe`, `BigDecimal.normalize`, `BigDecimal.scale` → nothing to write with minor units (the scale is fixed by the currency); `d.decimalPlaces()` in a decimal library
- `BigDecimal.sum` → `a + b` (bigint) or `a.plus(b)`
- `BigDecimal.sumAll` → `xs.reduce((a, b) => a + b, 0n)`
- `BigDecimal.multiply` → `a * b` (bigint) or `a.times(b)`
- `BigDecimal.multiplyAll` → `xs.reduce((a, b) => a * b, 1n)`
- `BigDecimal.subtract` → `a - b` (bigint) or `a.minus(b)`
- `BigDecimal.roundTerminal`, `BigDecimal.round`, `BigDecimal.truncate`, `BigDecimal.ceil`, `BigDecimal.floor` → `d.toDecimalPlaces(2, mode)` in a decimal library; for display only: `new Intl.NumberFormat(locale, { maximumFractionDigits: 2, roundingMode: 'halfEven' }).format(x)`
- `BigDecimal.divide` → `b === 0n ? undefined : a / b` (bigint, truncating) or `a.div(b)`
- `BigDecimal.divideUnsafe` → `a / b` (throws `RangeError` on `0n`)
- `BigDecimal.Order` → `(a, b) => (a < b ? -1 : a > b ? 1 : 0)` (bigint) or `(a, b) => a.cmp(b)`
- `BigDecimal.isLessThan`, `BigDecimal.isLessThanOrEqualTo`, `BigDecimal.isGreaterThan`, `BigDecimal.isGreaterThanOrEqualTo` → `a < b`, `a <= b`, `a > b`, `a >= b` (bigint) or `a.lt(b)` and friends
- `BigDecimal.between` → `min <= a && a <= max`
- `BigDecimal.clamp` → `a < min ? min : a > max ? max : a`
- `BigDecimal.min` → `a < b ? a : b`
- `BigDecimal.max` → `a > b ? a : b`
- `BigDecimal.sign` → `a > 0n ? 1 : a < 0n ? -1 : 0`
- `BigDecimal.abs` → `a < 0n ? -a : a` or `a.abs()`
- `BigDecimal.negate` → `-a`
- `BigDecimal.remainder`, `BigDecimal.remainderUnsafe` → `a % b` (bigint) or `a.mod(b)`
- `BigDecimal.Equivalence`, `BigDecimal.equals` → `a === b` (bigint) or `a.eq(b)`
- `BigDecimal.fromBigInt` → the bigint itself, or `new D(n.toString())`
- `BigDecimal.fromNumberUnsafe`, `BigDecimal.fromNumber` → `BigInt(Math.round(amount * 100))` or `new D(String(amount))`
- `BigDecimal.fromString`, `BigDecimal.fromStringUnsafe` → validate at the boundary with the Standard Schema validator, then `new D(text)`
- `BigDecimal.format` → `new Intl.NumberFormat(locale, { style: 'currency', currency }).format(Number(cents) / 100)` or `d.toString()`
- `BigDecimal.toExponential` → `d.toExponential()` or `new Intl.NumberFormat(locale, { notation: 'scientific' }).format(text)`
- `BigDecimal.toNumberUnsafe` → `Number(d.toString())`
- `BigDecimal.isInteger` → `cents % 100n === 0n` or `d.isInteger()`
- `BigDecimal.isZero` → `a === 0n`
- `BigDecimal.isNegative` → `a < 0n`
- `BigDecimal.isPositive` → `a > 0n`
- `BigDecimal.RoundingMode` → `Intl.NumberFormatOptions['roundingMode']` (`'ceil' | 'floor' | 'halfEven' | …`) or the library's rounding constant
- `BigDecimal.digitAt` → `d.toFixed(scale).at(index)` on the decimal string

## Use these instead
Arbitrary-precision decimals are a fine thing to need and an odd thing to get from your error-handling library.

- Nothing to install: `bigint` minor units plus `Intl.NumberFormat` cover most money code.
- [decimal.js](https://www.npmjs.com/package/decimal.js): Arbitrary-precision decimal arithmetic with rounding modes. Immutable values, no runtime of its own, runs on every runtime listed in C-02; MIT.
- [bignumber.js](https://www.npmjs.com/package/bignumber.js): The default of the migration. Decimal places and rounding mode are settings; immutable values, no dependencies; MIT.
- [dinero.js](https://www.npmjs.com/package/dinero.js): Money values with currency and allocation. When the domain is money rather than numbers; immutable, plain functions; MIT.

## Notes and gaps
- No platform decimal exists yet (the TC39 Decimal proposal is not shipped), so `platform` is not an honest answer for the whole module; it is a product area outside a typed-async library (RC-3).
- Snippets show the minor-units idiom (`bigint` cents) where it is a full replacement, and `D` as a stand-in for the decimal type of whichever decimal library the project uses (method names to be checked against it).
- Validation of decimal strings at a boundary belongs to the Standard Schema validator used with `@better-effect/schema`.

---
<!-- file: api/packages/effect/BigInt.md -->

# packages/effect/BigInt → better-effect
Upstream purpose: Helper functions around the native `bigint` type: arithmetic as functions, comparisons, safe division and roots, conversions, and Order/Equivalence/Reducer instances.
Module disposition: platform → native `bigint` operators and `BigInt()`; a few number-theory helpers are left to a math utility library
Package fate: see package summary

## Exports (37)
| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `BigInt` | const | `platform` | global `BigInt` | Re-export of the built-in |
| `isBigInt` | const | `platform` | `typeof x === 'bigint'` |  |
| `sum` | const | `platform` | `a + b` |  |
| `multiply` | const | `platform` | `a * b` |  |
| `subtract` | const | `platform` | `a - b` |  |
| `divide` | const | `platform` | `b === 0n ? undefined : a / b` | Guard replaces the Option result |
| `divideUnsafe` | const | `platform` | `a / b` | Throws `RangeError` on zero |
| `increment` | const | `platform` | `n + 1n` |  |
| `decrement` | const | `platform` | `n - 1n` |  |
| `Order` | const | `platform` | comparator `(a, b) => (a < b ? -1 : a > b ? 1 : 0)` | No `Order` type; `toSorted` takes this directly |
| `Equivalence` | const | `platform` | `a === b` | No `Equivalence` type |
| `isLessThan` | const | `platform` | `a < b` |  |
| `isLessThanOrEqualTo` | const | `platform` | `a <= b` |  |
| `isGreaterThan` | const | `platform` | `a > b` |  |
| `isGreaterThanOrEqualTo` | const | `platform` | `a >= b` |  |
| `between` | const | `platform` | `min <= n && n <= max` |  |
| `clamp` | const | `platform` | `n < min ? min : n > max ? max : n` |  |
| `min` | const | `platform` | `a < b ? a : b` | `Math.min` does not accept bigint |
| `max` | const | `platform` | `a > b ? a : b` |  |
| `sign` | const | `platform` | `n > 0n ? 1 : n < 0n ? -1 : 0` |  |
| `abs` | const | `platform` | `n < 0n ? -n : n` |  |
| `gcd` | const | `out-of-scope` | `const gcd = (a: bigint, b: bigint): bigint => (b === 0n ? (a < 0n ? -a : a) : gcd(b, a % b))` | No built-in; one line of Euclid |
| `lcm` | const | `out-of-scope` | `a === 0n \|\| b === 0n ? 0n : (a / gcd(a, b)) * b` (absolute value as needed) | No built-in |
| `sqrtUnsafe` | const | `out-of-scope` | Newton loop: `let x = n; let y = (x + 1n) / 2n; while (y < x) { x = y; y = (x + n / x) / 2n } return x` (guard `n < 0n` first) | No built-in integer root; a math utility library has it too |
| `sqrt` | const | `out-of-scope` | Newton loop: `let x = n; let y = (x + 1n) / 2n; while (y < x) { x = y; y = (x + n / x) / 2n } return x` (guard `n < 0n` first) | No built-in integer root; a math utility library has it too |
| `nthRoot` | const | `out-of-scope` | the same Newton loop with `y = ((k - 1n) * x + n / x ** (k - 1n)) / k`, or a math utility library | Rare outside cryptography and puzzles |
| `nthRootUnsafe` | const | `out-of-scope` | the same Newton loop with `y = ((k - 1n) * x + n / x ** (k - 1n)) / k`, or a math utility library | Rare outside cryptography and puzzles |
| `sumAll` | const | `platform` | `values.reduce((a, b) => a + b, 0n)` |  |
| `multiplyAll` | const | `platform` | `values.reduce((a, b) => a * b, 1n)` |  |
| `toNumber` | const | `platform` | `Number(n)` guarded by `Number.MIN_SAFE_INTEGER <= n && n <= Number.MAX_SAFE_INTEGER` | Guard replaces the Option result |
| `fromString` | const | `platform` | `BigInt(text)` in `try/catch` (throws `SyntaxError`), or validate with the Standard Schema validator |  |
| `fromNumber` | function | `platform` | `Number.isSafeInteger(n) ? BigInt(n) : undefined` |  |
| `remainder` | const | `platform` | `a % b` |  |
| `ReducerSum` | const | `not-needed` | `xs.reduce((a, b) => a + b, 0n)`, `xs.reduce((a, b) => a * b, 1n)`, `xs.reduce((a, b) => (a > b ? a : b))`, `xs.reduce((a, b) => (a < b ? a : b))` | No Reducer/Combiner type classes; pass a function to `reduce` |
| `ReducerMultiply` | const | `not-needed` | `xs.reduce((a, b) => a + b, 0n)`, `xs.reduce((a, b) => a * b, 1n)`, `xs.reduce((a, b) => (a > b ? a : b))`, `xs.reduce((a, b) => (a < b ? a : b))` | No Reducer/Combiner type classes; pass a function to `reduce` |
| `CombinerMax` | const | `not-needed` | `xs.reduce((a, b) => a + b, 0n)`, `xs.reduce((a, b) => a * b, 1n)`, `xs.reduce((a, b) => (a > b ? a : b))`, `xs.reduce((a, b) => (a < b ? a : b))` | No Reducer/Combiner type classes; pass a function to `reduce` |
| `CombinerMin` | const | `not-needed` | `xs.reduce((a, b) => a + b, 0n)`, `xs.reduce((a, b) => a * b, 1n)`, `xs.reduce((a, b) => (a > b ? a : b))`, `xs.reduce((a, b) => (a < b ? a : b))` | No Reducer/Combiner type classes; pass a function to `reduce` |

## You already have this
`BigInt.sum(a, b)`. For when `a + b` felt too direct.

**Built into the language or runtime (`platform`, 27)**

- `BigInt.BigInt` → global `BigInt`
- `BigInt.isBigInt` → `typeof x === 'bigint'`
- `BigInt.sum` → `a + b`
- `BigInt.multiply` → `a * b`
- `BigInt.subtract` → `a - b`
- `BigInt.divide` → `b === 0n ? undefined : a / b`
- `BigInt.divideUnsafe` → `a / b`
- `BigInt.increment` → `n + 1n`
- `BigInt.decrement` → `n - 1n`
- `BigInt.Order` → comparator `(a, b) => (a < b ? -1 : a > b ? 1 : 0)`
- `BigInt.Equivalence` → `a === b`
- `BigInt.isLessThan` → `a < b`
- `BigInt.isLessThanOrEqualTo` → `a <= b`
- `BigInt.isGreaterThan` → `a > b`
- `BigInt.isGreaterThanOrEqualTo` → `a >= b`
- `BigInt.between` → `min <= n && n <= max`
- `BigInt.clamp` → `n < min ? min : n > max ? max : n`
- `BigInt.min` → `a < b ? a : b`
- `BigInt.max` → `a > b ? a : b`
- `BigInt.sign` → `n > 0n ? 1 : n < 0n ? -1 : 0`
- `BigInt.abs` → `n < 0n ? -n : n`
- `BigInt.sumAll` → `values.reduce((a, b) => a + b, 0n)`
- `BigInt.multiplyAll` → `values.reduce((a, b) => a * b, 1n)`
- `BigInt.toNumber` → `Number(n)` guarded by `Number.MIN_SAFE_INTEGER <= n && n <= Number.MAX_SAFE_INTEGER`
- `BigInt.fromString` → `BigInt(text)` in `try/catch` (throws `SyntaxError`), or validate with the Standard Schema validator
- `BigInt.fromNumber` → `Number.isSafeInteger(n) ? BigInt(n) : undefined`
- `BigInt.remainder` → `a % b`

**The concept is gone; this is what you write instead (`not-needed`, 4)**

- `BigInt.ReducerSum`, `BigInt.ReducerMultiply`, `BigInt.CombinerMax`, `BigInt.CombinerMin` → `xs.reduce((a, b) => a + b, 0n)`, `xs.reduce((a, b) => a * b, 1n)`, `xs.reduce((a, b) => (a > b ? a : b))`, `xs.reduce((a, b) => (a < b ? a : b))`

**Not ours to ship; use this (`out-of-scope`, 6)**

- `BigInt.gcd` → `const gcd = (a: bigint, b: bigint): bigint => (b === 0n ? (a < 0n ? -a : a) : gcd(b, a % b))`
- `BigInt.lcm` → `a === 0n || b === 0n ? 0n : (a / gcd(a, b)) * b` (absolute value as needed)
- `BigInt.sqrtUnsafe`, `BigInt.sqrt` → Newton loop: `let x = n; let y = (x + 1n) / 2n; while (y < x) { x = y; y = (x + n / x) / 2n } return x` (guard `n < 0n` first)
- `BigInt.nthRoot`, `BigInt.nthRootUnsafe` → the same Newton loop with `y = ((k - 1n) * x + n / x ** (k - 1n)) / k`, or a math utility library

## Notes and gaps
- Function forms of operators exist upstream to feed `pipe`; without pipe-centred style the operators themselves are the API.
- "Safe" variants that return Option upstream become an explicit guard (`if (b === 0n) …`) before the operator.

---
<!-- file: api/packages/effect/Boolean.md -->

# packages/effect/Boolean → better-effect
Upstream purpose: Function forms of boolean operators plus guards, a matcher and Order/Equivalence/Reducer instances for booleans.
Module disposition: platform → native boolean operators (`!`, `&&`, `\|\|`, `!==`) and `if`
Package fate: see package summary

## Exports (17)
| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Boolean` | const | `platform` | global `Boolean` | Re-export of the built-in |
| `isBoolean` | const | `platform` | `typeof x === 'boolean'` |  |
| `match` | const | `platform` | `cond ? onTrue() : onFalse()` |  |
| `Order` | const | `platform` | comparator `(a, b) => Number(a) - Number(b)` | No `Order` type |
| `Equivalence` | const | `platform` | `a === b` |  |
| `not` | const | `platform` | `!a` |  |
| `and` | const | `platform` | `a && b` |  |
| `nand` | const | `platform` | `!(a && b)` |  |
| `or` | const | `platform` | `a \|\| b` |  |
| `nor` | const | `platform` | `!(a \|\| b)` |  |
| `xor` | const | `platform` | `a !== b` |  |
| `eqv` | const | `platform` | `a === b` |  |
| `implies` | const | `platform` | `!a \|\| b` |  |
| `every` | const | `platform` | `values.every(Boolean)` |  |
| `some` | const | `platform` | `values.some(Boolean)` |  |
| `ReducerAnd` | const | `not-needed` | `xs.every(Boolean)` / `xs.some(Boolean)` | No Reducer type class; `every` / `some` |
| `ReducerOr` | const | `not-needed` | `xs.every(Boolean)` / `xs.some(Boolean)` | No Reducer type class; `every` / `some` |

## You already have this
`Boolean.and(a, b)`. For when `&&` felt too lightweight.

**Built into the language or runtime (`platform`, 15)**

- `Boolean.Boolean` → global `Boolean`
- `Boolean.isBoolean` → `typeof x === 'boolean'`
- `Boolean.match` → `cond ? onTrue() : onFalse()`
- `Boolean.Order` → comparator `(a, b) => Number(a) - Number(b)`
- `Boolean.Equivalence`, `Boolean.eqv` → `a === b`
- `Boolean.not` → `!a`
- `Boolean.and` → `a && b`
- `Boolean.nand` → `!(a && b)`
- `Boolean.or` → `a || b`
- `Boolean.nor` → `!(a || b)`
- `Boolean.xor` → `a !== b`
- `Boolean.implies` → `!a || b`
- `Boolean.every` → `values.every(Boolean)`
- `Boolean.some` → `values.some(Boolean)`

**The concept is gone; this is what you write instead (`not-needed`, 2)**

- `Boolean.ReducerAnd`, `Boolean.ReducerOr` → `xs.every(Boolean)` / `xs.some(Boolean)`

## Notes and gaps
- Entire module exists to make operators pipeable; nothing remains once operators are used directly.

---
<!-- file: api/packages/effect/Brand.md -->

# packages/effect/Brand → better-effect
Upstream purpose: Nominal ("branded") types: a type-level brand marker plus constructors that either only retype a value or validate it first, returning a typed error on failure.
Module disposition: standard → the brand feature of the Standard Schema validator used through `@better-effect/schema` (`decode(schema)` yields the branded type); a pure type-level brand is a plain TS intersection
Package fate: see package summary

## Exports (9)
| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Brand` | interface | `platform` | TS intersection type `T & { readonly __brand: 'Name' }` | Type idiom; no runtime |
| `Constructor` | interface | `standard` | a Standard Schema v1 schema whose output type is branded | The schema is the constructor: validate, then type |
| `BrandError` | class | `package` | `ParseError` from `@better-effect/schema` | One error type for all boundary validation |
| `Brand` | namespace | `not-needed` | `type Unbranded<B> = B extends infer T & { readonly __brand: string } ? T : never` if you really need to peel a brand | Type helpers for the upstream constructor machinery |
| `Branded` | type | `platform` | local alias `type Branded<T, B extends string> = T & { readonly __brand: B }` | One line in the application if wanted |
| `nominal` | function | `platform` | type assertion `value as UserId` in one named function | No runtime check upstream either |
| `make` | function | `package` | `decode(schema)` from `@better-effect/schema` with the validator's brand feature → `Op<UserId, ParseError>` |  |
| `check` | function | `standard` | validator checks/refinements on the branded schema |  |
| `all` | function | `standard` | `z.int().brand<'Int'>().check(z.gte(0)).brand<'NonNegative'>()` | R-B: concrete replacement added (thin target). |

## You already have this
A branded type is one intersection. The rest is a validator, and you already have one of those.

**Built into the language or runtime (`platform`, 3)**

- `Brand.Brand` → TS intersection type `T & { readonly __brand: 'Name' }`
- `Brand.Branded` → local alias `type Branded<T, B extends string> = T & { readonly __brand: B }`
- `Brand.nominal` → type assertion `value as UserId` in one named function

**Covered by an open standard (`standard`, 3)**

- `Brand.Constructor` → a Standard Schema v1 schema whose output type is branded
- `Brand.check` → validator checks/refinements on the branded schema
- `Brand.all` → `z.int().brand<'Int'>().check(z.gte(0)).brand<'NonNegative'>()`

**The concept is gone; this is what you write instead (`not-needed`, 1)**

- `Brand.Brand` → `type Unbranded<B> = B extends infer T & { readonly __brand: string } ? T : never` if you really need to peel a brand

## Use these instead
A brand is a type-level sticker. Your validator already prints them.

- Nothing to install: `type UserId = string & { readonly __brand: 'UserId' }` for the type-only case.
- [zod](https://www.npmjs.com/package/zod): Schema validation with `.brand<'UserId'>()`. Implements Standard Schema v1, so `decode(schema)` from `@better-effect/schema` returns the branded type; MIT.
- [valibot](https://www.npmjs.com/package/valibot): Modular schema validation with a `brand` action. Standard Schema v1, very small bundles for edge workers; MIT.
- [arktype](https://www.npmjs.com/package/arktype): Type-syntax schemas with branding. Standard Schema v1; fast validation; MIT.

## Notes and gaps
- Branding is a type idiom, not a runtime capability: `type UserId = string & { readonly __brand: 'UserId' }`. Validation plus branding is what validators already do, and `@better-effect/schema` turns that into `Op<A, ParseError>`.
- No brand helper is proposed for `@better-effect/core`: it would spend exports from the 60-export budget (QG-01) on something TypeScript and validators already cover.

---
<!-- file: api/packages/effect/ByteSize.md -->

# packages/effect/ByteSize → better-effect
Upstream purpose: A value type for sizes in bytes with decimal (kB, MB…) and binary (KiB, MiB…) unit constructors, parsing from strings, arithmetic, comparison and formatting.
Module disposition: not-needed → a plain `number` (or `bigint`) of bytes; `Intl.NumberFormat` unit formatting for display
Package fate: see package summary

## Exports (56)
| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `ByteSize` | type | `not-needed` | plain `number` of bytes (`bigint` beyond 2^53) | No wrapper type (RC-3) |
| `Input` | type | `not-needed` | `number` | One accepted representation (DL-04) |
| `DecimalUnit` | type | `platform` | `Intl.NumberFormat` unit identifiers (`'kilobyte'`, `'megabyte'`, …) | Binary units have no Intl identifier |
| `BinaryUnit` | type | `platform` | `Intl.NumberFormat` unit identifiers (`'kilobyte'`, `'megabyte'`, …) | Binary units have no Intl identifier |
| `Unit` | type | `platform` | `Intl.NumberFormat` unit identifiers (`'kilobyte'`, `'megabyte'`, …) | Binary units have no Intl identifier |
| `FormatOptions` | type | `platform` | `Intl.NumberFormatOptions` (`style: 'unit'`, `unit`, `unitDisplay`, `notation: 'compact'`) |  |
| `zero` | const | `platform` | `0` |  |
| `fromStringUnsafe` | const | `standard` | string-to-number transform in the Standard Schema validator (via `@better-effect/schema` / `@better-effect/config`) | Parsing happens once at the boundary |
| `fromString` | const | `standard` | string-to-number transform in the Standard Schema validator (via `@better-effect/schema` / `@better-effect/config`) | Parsing happens once at the boundary |
| `fromInputUnsafe` | const | `not-needed` | nothing to write: the input is already a `number` of bytes | Only one input shape exists |
| `fromInput` | const | `not-needed` | nothing to write: the input is already a `number` of bytes | Only one input shape exists |
| `bytes` | const | `platform` | the number itself |  |
| `kilobytes` | const | `platform` | numeric literal with exponent, e.g. `5 * 1e6` (named constants `KB = 1e3`, `MB = 1e6` if wanted) | Beyond petabytes use `bigint` |
| `megabytes` | const | `platform` | numeric literal with exponent, e.g. `5 * 1e6` (named constants `KB = 1e3`, `MB = 1e6` if wanted) | Beyond petabytes use `bigint` |
| `gigabytes` | const | `platform` | numeric literal with exponent, e.g. `5 * 1e6` (named constants `KB = 1e3`, `MB = 1e6` if wanted) | Beyond petabytes use `bigint` |
| `terabytes` | const | `platform` | numeric literal with exponent, e.g. `5 * 1e6` (named constants `KB = 1e3`, `MB = 1e6` if wanted) | Beyond petabytes use `bigint` |
| `petabytes` | const | `platform` | numeric literal with exponent, e.g. `5 * 1e6` (named constants `KB = 1e3`, `MB = 1e6` if wanted) | Beyond petabytes use `bigint` |
| `exabytes` | const | `platform` | numeric literal with exponent, e.g. `5 * 1e6` (named constants `KB = 1e3`, `MB = 1e6` if wanted) | Beyond petabytes use `bigint` |
| `zettabytes` | const | `platform` | numeric literal with exponent, e.g. `5 * 1e6` (named constants `KB = 1e3`, `MB = 1e6` if wanted) | Beyond petabytes use `bigint` |
| `yottabytes` | const | `platform` | numeric literal with exponent, e.g. `5 * 1e6` (named constants `KB = 1e3`, `MB = 1e6` if wanted) | Beyond petabytes use `bigint` |
| `ronnabytes` | const | `platform` | numeric literal with exponent, e.g. `5 * 1e6` (named constants `KB = 1e3`, `MB = 1e6` if wanted) | Beyond petabytes use `bigint` |
| `quettabytes` | const | `platform` | numeric literal with exponent, e.g. `5 * 1e6` (named constants `KB = 1e3`, `MB = 1e6` if wanted) | Beyond petabytes use `bigint` |
| `kibibytes` | const | `platform` | power of two, e.g. `5 * 2 ** 20` | Beyond pebibytes use `bigint` |
| `mebibytes` | const | `platform` | power of two, e.g. `5 * 2 ** 20` | Beyond pebibytes use `bigint` |
| `gibibytes` | const | `platform` | power of two, e.g. `5 * 2 ** 20` | Beyond pebibytes use `bigint` |
| `tebibytes` | const | `platform` | power of two, e.g. `5 * 2 ** 20` | Beyond pebibytes use `bigint` |
| `pebibytes` | const | `platform` | power of two, e.g. `5 * 2 ** 20` | Beyond pebibytes use `bigint` |
| `exbibytes` | const | `platform` | power of two, e.g. `5 * 2 ** 20` | Beyond pebibytes use `bigint` |
| `zebibytes` | const | `platform` | power of two, e.g. `5 * 2 ** 20` | Beyond pebibytes use `bigint` |
| `yobibytes` | const | `platform` | power of two, e.g. `5 * 2 ** 20` | Beyond pebibytes use `bigint` |
| `isByteSize` | const | `not-needed` | `typeof n === 'number'` | No wrapper type to detect |
| `isZero` | const | `platform` | `n === 0` |  |
| `toBigInt` | const | `platform` | `BigInt(n)` |  |
| `toNumber` | const | `platform` | the number itself / `Number(big)` |  |
| `toNumberUnsafe` | const | `platform` | the number itself / `Number(big)` |  |
| `toUnit` | const | `platform` | division, e.g. `n / 1e6` |  |
| `Order` | const | `platform` | comparator `(a, b) => a - b` |  |
| `Equivalence` | const | `platform` | `a === b` |  |
| `between` | const | `platform` | `min <= n && n <= max` |  |
| `min` | const | `platform` | `Math.min(a, b)` |  |
| `max` | const | `platform` | `Math.max(a, b)` |  |
| `clamp` | const | `platform` | `Math.min(Math.max(n, min), max)` |  |
| `isLessThan` | const | `platform` | `< <= > >=` |  |
| `isLessThanOrEqualTo` | const | `platform` | `< <= > >=` |  |
| `isGreaterThan` | const | `platform` | `< <= > >=` |  |
| `isGreaterThanOrEqualTo` | const | `platform` | `< <= > >=` |  |
| `equals` | const | `platform` | `a === b` |  |
| `sum` | const | `platform` | `a + b` |  |
| `subtract` | const | `platform` | `a - b` with an explicit `>= 0` check where it matters |  |
| `subtractUnsafe` | const | `platform` | `a - b` with an explicit `>= 0` check where it matters |  |
| `times` | const | `platform` | `a * k` |  |
| `divide` | const | `platform` | `a / k` with a zero guard |  |
| `format` | const | `platform` | `new Intl.NumberFormat(locale, { style: 'unit', unit: 'megabyte', unitDisplay: 'narrow' }).format(n / 1e6)` | Binary units: formatting library or local helper |
| `ReducerSum` | const | `not-needed` | `sizes.reduce((a, b) => a + b, 0)`, `Math.max(...sizes)`, `Math.min(...sizes)` | No Reducer/Combiner type classes |
| `CombinerMax` | const | `not-needed` | `sizes.reduce((a, b) => a + b, 0)`, `Math.max(...sizes)`, `Math.min(...sizes)` | No Reducer/Combiner type classes |
| `CombinerMin` | const | `not-needed` | `sizes.reduce((a, b) => a + b, 0)`, `Math.max(...sizes)`, `Math.min(...sizes)` | No Reducer/Combiner type classes |

## You already have this
A wrapper type so that a number of bytes is no longer a number. We kept the number.

**Built into the language or runtime (`platform`, 46)**

- `ByteSize.DecimalUnit`, `ByteSize.BinaryUnit`, `ByteSize.Unit` → `Intl.NumberFormat` unit identifiers (`'kilobyte'`, `'megabyte'`, …)
- `ByteSize.FormatOptions` → `Intl.NumberFormatOptions` (`style: 'unit'`, `unit`, `unitDisplay`, `notation: 'compact'`)
- `ByteSize.zero` → `0`
- `ByteSize.bytes` → the number itself
- `ByteSize.kilobytes`, `ByteSize.megabytes`, `ByteSize.gigabytes`, `ByteSize.terabytes`, `ByteSize.petabytes`, `ByteSize.exabytes`, `ByteSize.zettabytes`, `ByteSize.yottabytes`, `ByteSize.ronnabytes`, `ByteSize.quettabytes` → numeric literal with exponent, e.g. `5 * 1e6` (named constants `KB = 1e3`, `MB = 1e6` if wanted)
- `ByteSize.kibibytes`, `ByteSize.mebibytes`, `ByteSize.gibibytes`, `ByteSize.tebibytes`, `ByteSize.pebibytes`, `ByteSize.exbibytes`, `ByteSize.zebibytes`, `ByteSize.yobibytes` → power of two, e.g. `5 * 2 ** 20`
- `ByteSize.isZero` → `n === 0`
- `ByteSize.toBigInt` → `BigInt(n)`
- `ByteSize.toNumber`, `ByteSize.toNumberUnsafe` → the number itself / `Number(big)`
- `ByteSize.toUnit` → division, e.g. `n / 1e6`
- `ByteSize.Order` → comparator `(a, b) => a - b`
- `ByteSize.Equivalence`, `ByteSize.equals` → `a === b`
- `ByteSize.between` → `min <= n && n <= max`
- `ByteSize.min` → `Math.min(a, b)`
- `ByteSize.max` → `Math.max(a, b)`
- `ByteSize.clamp` → `Math.min(Math.max(n, min), max)`
- `ByteSize.isLessThan`, `ByteSize.isLessThanOrEqualTo`, `ByteSize.isGreaterThan`, `ByteSize.isGreaterThanOrEqualTo` → `< <= > >=`
- `ByteSize.sum` → `a + b`
- `ByteSize.subtract`, `ByteSize.subtractUnsafe` → `a - b` with an explicit `>= 0` check where it matters
- `ByteSize.times` → `a * k`
- `ByteSize.divide` → `a / k` with a zero guard
- `ByteSize.format` → `new Intl.NumberFormat(locale, { style: 'unit', unit: 'megabyte', unitDisplay: 'narrow' }).format(n / 1e6)`

**Covered by an open standard (`standard`, 2)**

- `ByteSize.fromStringUnsafe`, `ByteSize.fromString` → string-to-number transform in the Standard Schema validator (via `@better-effect/schema` / `@better-effect/config`)

**The concept is gone; this is what you write instead (`not-needed`, 8)**

- `ByteSize.ByteSize` → plain `number` of bytes (`bigint` beyond 2^53)
- `ByteSize.Input` → `number`
- `ByteSize.fromInputUnsafe`, `ByteSize.fromInput` → nothing to write: the input is already a `number` of bytes
- `ByteSize.isByteSize` → `typeof n === 'number'`
- `ByteSize.ReducerSum`, `ByteSize.CombinerMax`, `ByteSize.CombinerMin` → `sizes.reduce((a, b) => a + b, 0)`, `Math.max(...sizes)`, `Math.min(...sizes)`

## Use these instead
A number of bytes is a number. Formatting it for humans is the only part that needs help.

- Nothing to install: `new Intl.NumberFormat(locale, { style: 'unit', unit: 'megabyte' })` for decimal units.
- [pretty-bytes](https://www.npmjs.com/package/pretty-bytes): Human-readable byte sizes, decimal or binary. One pure function, ESM, no dependencies; MIT.
- [filesize](https://www.npmjs.com/package/filesize): Byte-size formatting with many unit standards. When IEC/JEDEC output options matter; BSD-3-Clause.

## Notes and gaps
- better-effect has no option that takes a byte size except possibly `@better-effect/stream` buffer limits and `@better-effect/cache` capacity, which take plain numbers.
- Parsing human strings such as "10MB" (used upstream by `Config.ByteSize`) is a validator transform in the application's Standard Schema validator.
- `Intl.NumberFormat` supports decimal units from `byte` to `petabyte` only; binary-unit (KiB) formatting needs a formatting library or a short helper.

---
<!-- file: api/packages/effect/Bytes.md -->

# packages/effect/Bytes → better-effect
Upstream purpose: Three helpers for `Uint8Array`: concatenate chunks, compare for equality and order lexicographically.
Module disposition: platform → `Uint8Array` / `Blob` APIs and a short loop
Package fate: see package summary

## Exports (3)
| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `concat` | const | `platform` | allocate `new Uint8Array(total)` and `set` each chunk at its offset; or `new Uint8Array(await new Blob(chunks).arrayBuffer())` | Six-line helper; `@better-effect/stream` needs the same internally for byte collection |
| `Equivalence` | const | `platform` | `a.length === b.length && a.every((x, i) => x === b[i])` | No `Equivalence` type |
| `Order` | const | `platform` | loop comparing byte by byte, then lengths | No `Order` type; rarely needed outside key ordering |

## You already have this
Three functions over `Uint8Array`; the platform had opinions on these already.

**Built into the language or runtime (`platform`, 3)**

- `Bytes.concat` → allocate `new Uint8Array(total)` and `set` each chunk at its offset; or `new Uint8Array(await new Blob(chunks).arrayBuffer())`
- `Bytes.Equivalence` → `a.length === b.length && a.every((x, i) => x === b[i])`
- `Bytes.Order` → loop comparing byte by byte, then lengths

## Notes and gaps
- Node-only alternatives exist (`Buffer.concat`, `Buffer.compare`) but C-02 requires edge and browser portability, so the portable idioms are listed.

---
<!-- file: api/packages/effect/Cache.md -->

# packages/effect/Cache → better-effect
Upstream purpose: A keyed, capacity-bounded cache whose values come from an effectful lookup, with fixed or result-dependent TTL, shared in-flight lookups, manual set/invalidate/refresh and inspection of entries.
Module disposition: package → `@better-effect/cache` `memo(op, { key, ttl(result), inFlight, capacity })`
Package fate: see package summary

## Exports (17)
| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Cache` | interface | `package` | the memoised op returned by `@better-effect/cache` `memo(…)` | No separate cache object type; the wrapper is the cache |
| `Entry` | interface | `not-needed` | nothing to write: `memoised.peek(key)` (N-C08-01) is the only view of an entry | Internal entry record (deferred + expiry); not public in `memo` |
| `makeWith` | const | `package` | `memo(op, { key, ttl: (result) => ms, inFlight: 'share', capacity })` | B-02: TTL from the result |
| `make` | const | `package` | `memo(op, { key, ttl: () => ms, capacity })` | Fixed TTL is the constant-function case |
| `get` | const | `package` | `await use(memoised(key))` | Calling the memoised op is the lookup |
| `getOption` | const | `new-in-be` | N-C08-01: `memoised.peek(key)` → cached `Result` or `undefined`, never triggers the loader | No Option; `undefined` means absent |
| `getSuccess` | const | `new-in-be` | N-C08-01: `memoised.peek(key)` then `r?.kind === 'ok' ? r.value : undefined` | Same handle method |
| `set` | const | `new-in-be` | N-C08-01: `memoised.set(key, value)` | Seeding from a write path |
| `has` | const | `open` | Q-C08-09: does the memo handle expose `has(key)` (or is `peek(key) !== undefined` enough)? | Introspection question |
| `invalidate` | const | `new-in-be` | N-C08-01: `memoised.invalidate(key)` | Needed by R3 (drop a rejected secret) |
| `invalidateWhen` | const | `new-in-be` | N-C08-01: `const r = memoised.peek(key); if (r?.kind === 'ok' && pred(r.value)) memoised.invalidate(key)` | Composition of two handle methods; no dedicated function |
| `refresh` | const | `new-in-be` | N-C08-01: `memoised.refresh(key)` → `Op` that reloads and replaces the entry |  |
| `invalidateAll` | const | `new-in-be` | N-C08-01: `memoised.invalidateAll()` |  |
| `size` | const | `open` | Q-C08-09: expose `size` on the memo handle? | Introspection question |
| `keys` | const | `open` | Q-C08-09: expose iteration over live entries on the memo handle? | Introspection question |
| `values` | const | `open` | Q-C08-09: expose iteration over live entries on the memo handle? | Introspection question |
| `entries` | const | `open` | Q-C08-09: expose iteration over live entries on the memo handle? | Introspection question |

## You already have this
**The concept is gone; this is what you write instead (`not-needed`, 1)**

- `Cache.Entry` → nothing to write: `memoised.peek(key)` (N-C08-01) is the only view of an entry

## Notes and gaps
- Covered by G1 parity row "Cache" and gap B-02 (result-dependent TTL, shared in-flight calls). Reading through the cache is simply calling the memoised op with `use`.
- N-C08-01 (new-in-be): G2 describes `memo` only as a wrapper. Upstream also offers manual control. Proposal: the value returned by `memo` is the op function plus a small handle: `invalidate(key)`, `invalidateAll()`, `refresh(key)`, `peek(key)`, `set(key, value)`. Rationale: R3's router needs to drop a secret after a signature rejection; without `invalidate` the only way is a zero TTL trick.
- Q-C08-09 (open): should the memo handle expose introspection (`size`, key/value/entry iteration, `has`) for metrics and debugging, or stay opaque and report through `@better-effect/opentelemetry` only? Opaque keeps the surface small (QG-01); introspection eases cache-hit dashboards.
- Sketch (example only): `const getSecret = memo(loadSecret, { key: (id: string) => id, ttl: (r) => (r.kind === 'ok' && r.value ? 300_000 : 0), inFlight: 'share', capacity: 100 }); const s = await use(getSecret(id)); getSecret.invalidate(id);`

---
<!-- file: api/packages/effect/Cause.md -->

# packages/effect/Cause → better-effect
Upstream purpose: The full description of why an effect failed: a collection of reasons, each a typed failure, a defect or an interruption, with constructors, queries, pretty-printing and annotations. Also hosts a handful of built-in error classes (timeout, no-such-element, illegal argument, capacity, unknown) and the `Done` end-of-stream signal.
Module disposition: not-needed → no cause tree (DL-27, CC-01); typed failures are `Result` errors, defects are `defect` results that keep the original thrown value, interruption is an `AbortSignal` reason, and `settle` in `@better-effect/core` tells the four outcomes apart
Package fate: see package summary

## Exports (75)
| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `TypeId` | const | `not-needed` | nothing to write: delete the import | Runtime brands for types that do not exist (DL-27) |
| `ReasonTypeId` | const | `not-needed` | nothing to write: delete the import | Runtime brands for types that do not exist (DL-27) |
| `Cause` | interface | `not-needed` | `settle` outcome in `@better-effect/core` (`kind: 'ok' \| 'failure' \| 'defect' \| 'aborted'`) | No cause tree (DL-27, CC-01) |
| `isCause` | const | `not-needed` | `'kind' in outcome` (it is a plain union from `settle`) | Nothing to detect |
| `isReason` | const | `not-needed` | `'kind' in outcome` (it is a plain union from `settle`) | Nothing to detect |
| `Reason` | type | `not-needed` | the `kind` discriminant of the `settle` outcome | One outcome, not a list of reasons |
| `isFailReason` | const | `core` | `outcome.kind === 'failure'` after `settle` | B-04 |
| `isDieReason` | const | `core` | `outcome.kind === 'defect'` after `settle` | B-04 |
| `isInterruptReason` | const | `core` | `outcome.kind === 'aborted'` after `settle` | B-04 |
| `Cause` | namespace | `not-needed` | `Extract<Settled<A, E>, { kind: 'failure' }>['error']` if you need the error type of an outcome | Type helpers for the cause tree |
| `Reason` | namespace | `not-needed` | `Extract<Settled<A, E>, { kind: 'failure' }>['error']` if you need the error type of an outcome | Type helpers for the cause tree |
| `Die` | interface | `platform` | a thrown `Error` (defect) with its native stack | DL-27 |
| `Fail` | interface | `core` | `{ ok: false, error }` branch of `Result` | Failures are values |
| `Interrupt` | interface | `platform` | `AbortSignal` abort with `signal.reason` | CC-02 |
| `fromReasons` | const | `not-needed` | `fail(error)` for a failure, `throw error` for a defect, `controller.abort(reason)` for an abort | No cause value to construct |
| `empty` | const | `not-needed` | `fail(error)` for a failure, `throw error` for a defect, `controller.abort(reason)` for an abort | No cause value to construct |
| `fail` | const | `core` | `fail(error)` in a body; `err(error)` for a bare `Result` |  |
| `die` | const | `platform` | `throw new Error(message, { cause })` | Defects stay native throws (DL-27) |
| `interrupt` | const | `platform` | `controller.abort(reason)` | Cancellation is a signal, not a value |
| `makeFailReason` | const | `not-needed` | `fail(error)` for a failure, `throw error` for a defect, `controller.abort(reason)` for an abort | No cause value to construct |
| `makeDieReason` | const | `not-needed` | `fail(error)` for a failure, `throw error` for a defect, `controller.abort(reason)` for an abort | No cause value to construct |
| `makeInterruptReason` | const | `not-needed` | `fail(error)` for a failure, `throw error` for a defect, `controller.abort(reason)` for an abort | No cause value to construct |
| `hasInterruptsOnly` | const | `core` | `outcome.kind === 'aborted'` after `settle` | Direct R3 mapping (compensate unless aborted) |
| `map` | const | `core` | `mapError(op, f)` | Only one typed error exists per outcome |
| `combine` | const | `platform` | `new AggregateError([e1, e2])` | Concurrent failures (CC-01) |
| `squash` | const | `core` | `causeOf(outcome)` after `settle` (the outcome is not ok) | `causeOf` gives the error, the defect or the abort reason (Q1, #2727) |
| `hasFails` | const | `core` | `outcome.kind === 'failure'` then `outcome.error` (or `result.kind !== 'ok'` then `result.error`) | Nothing to search; no Option |
| `findFail` | const | `core` | `outcome.kind === 'failure'` then `outcome.error` (or `result.kind !== 'ok'` then `result.error`) | Nothing to search; no Option |
| `findError` | const | `core` | `outcome.kind === 'failure'` then `outcome.error` (or `result.kind !== 'ok'` then `result.error`) | Nothing to search; no Option |
| `findErrorOption` | const | `core` | `outcome.kind === 'failure'` then `outcome.error` (or `result.kind !== 'ok'` then `result.error`) | Nothing to search; no Option |
| `hasDies` | const | `core` | `outcome.kind === 'defect'` then `outcome.defect` |  |
| `findDie` | const | `core` | `outcome.kind === 'defect'` then `outcome.defect` |  |
| `findDefect` | const | `core` | `outcome.kind === 'defect'` then `outcome.defect` |  |
| `hasInterrupts` | const | `core` | `outcome.kind === 'aborted'` then `outcome.reason` (the signal's reason) |  |
| `findInterrupt` | const | `core` | `outcome.kind === 'aborted'` then `outcome.reason` (the signal's reason) |  |
| `interruptors` | const | `not-needed` | `signal.reason` (set it yourself: `controller.abort({ by: 'shutdown' })`) | No fiber ids (DL-01); who aborted is carried in `signal.reason` if the caller sets it |
| `filterInterruptors` | const | `not-needed` | `signal.reason` (set it yourself: `controller.abort({ by: 'shutdown' })`) | No fiber ids (DL-01); who aborted is carried in `signal.reason` if the caller sets it |
| `prettyErrors` | const | `platform` | native `error.stack` and `Error.cause`; `console.error(error)` / `node:util` `inspect` | Native stacks are a goal (QG-02) |
| `pretty` | const | `platform` | native `error.stack` and `Error.cause`; `console.error(error)` / `node:util` `inspect` | Native stacks are a goal (QG-02) |
| `YieldableError` | interface | `core` | `NamedError('X')<{…}>` classes passed to `fail` | Errors are not yielded; they are returned through `fail` |
| `isNoSuchElementError` | const | `not-needed` | absence is `undefined`; declare an own `NamedError('NotFound')` where it is a domain error | No Option, so no generic "missing element" error |
| `NoSuchElementErrorTypeId` | const | `not-needed` | absence is `undefined`; declare an own `NamedError('NotFound')` where it is a domain error | No Option, so no generic "missing element" error |
| `NoSuchElementError` | interface | `not-needed` | absence is `undefined`; declare an own `NamedError('NotFound')` where it is a domain error | No Option, so no generic "missing element" error |
| `NoSuchElementError` | const | `not-needed` | absence is `undefined`; declare an own `NamedError('NotFound')` where it is a domain error | No Option, so no generic "missing element" error |
| `isDone` | const | `platform` | iterator protocol `{ done: true, value }`; closing a `@better-effect/sync` `channel` | End of data is the platform's done signal, not an error value |
| `DoneTypeId` | const | `platform` | iterator protocol `{ done: true, value }`; closing a `@better-effect/sync` `channel` | End of data is the platform's done signal, not an error value |
| `Done` | interface | `platform` | iterator protocol `{ done: true, value }`; closing a `@better-effect/sync` `channel` | End of data is the platform's done signal, not an error value |
| `Done` | namespace | `platform` | iterator protocol `{ done: true, value }`; closing a `@better-effect/sync` `channel` | End of data is the platform's done signal, not an error value |
| `Done` | const | `platform` | iterator protocol `{ done: true, value }`; closing a `@better-effect/sync` `channel` | End of data is the platform's done signal, not an error value |
| `done` | const | `platform` | iterator protocol `{ done: true, value }`; closing a `@better-effect/sync` `channel` | End of data is the platform's done signal, not an error value |
| `TimeoutErrorTypeId` | const | `open` | Q-C08-01: typed `TimeoutError` tag in `E` from `timeout` without `orElse`, or platform `DOMException` `TimeoutError` as abort reason? | See notes |
| `isTimeoutError` | const | `open` | Q-C08-01: typed `TimeoutError` tag in `E` from `timeout` without `orElse`, or platform `DOMException` `TimeoutError` as abort reason? | See notes |
| `TimeoutError` | interface | `open` | Q-C08-01: typed `TimeoutError` tag in `E` from `timeout` without `orElse`, or platform `DOMException` `TimeoutError` as abort reason? | See notes |
| `TimeoutError` | const | `open` | Q-C08-01: typed `TimeoutError` tag in `E` from `timeout` without `orElse`, or platform `DOMException` `TimeoutError` as abort reason? | See notes |
| `IllegalArgumentErrorTypeId` | const | `platform` | thrown `RangeError` / `TypeError` | Programmer errors are defects (CC-01) |
| `isIllegalArgumentError` | const | `platform` | thrown `RangeError` / `TypeError` | Programmer errors are defects (CC-01) |
| `IllegalArgumentError` | interface | `platform` | thrown `RangeError` / `TypeError` | Programmer errors are defects (CC-01) |
| `IllegalArgumentError` | const | `platform` | thrown `RangeError` / `TypeError` | Programmer errors are defects (CC-01) |
| `isExceededCapacityError` | const | `package` | `@better-effect/sync` `channel` strategy: bounded waits, `dropping`/`sliding` discard; a rejected offer is a return value | No dedicated error class |
| `ExceededCapacityErrorTypeId` | const | `package` | `@better-effect/sync` `channel` strategy: bounded waits, `dropping`/`sliding` discard; a rejected offer is a return value | No dedicated error class |
| `ExceededCapacityError` | interface | `package` | `@better-effect/sync` `channel` strategy: bounded waits, `dropping`/`sliding` discard; a rejected offer is a return value | No dedicated error class |
| `ExceededCapacityError` | const | `package` | `@better-effect/sync` `channel` strategy: bounded waits, `dropping`/`sliding` discard; a rejected offer is a return value | No dedicated error class |
| `AsyncFiberErrorTypeId` | const | `not-needed` | nothing to write: `await run(op, deps)`; there is no synchronous run to get wrong | No synchronous run of async work exists (DL-01), so the error cannot occur |
| `isAsyncFiberError` | const | `not-needed` | nothing to write: `await run(op, deps)`; there is no synchronous run to get wrong | No synchronous run of async work exists (DL-01), so the error cannot occur |
| `AsyncFiberError` | interface | `not-needed` | nothing to write: `await run(op, deps)`; there is no synchronous run to get wrong | No synchronous run of async work exists (DL-01), so the error cannot occur |
| `AsyncFiberError` | const | `not-needed` | nothing to write: `await run(op, deps)`; there is no synchronous run to get wrong | No synchronous run of async work exists (DL-01), so the error cannot occur |
| `UnknownErrorTypeId` | const | `platform` | `new Error(message, { cause })`; in practice `airlock({ classify: mapError })(f)` forces a mapping to a tagged error | An unmapped throw is a defect |
| `isUnknownError` | const | `platform` | `new Error(message, { cause })`; in practice `airlock({ classify: mapError })(f)` forces a mapping to a tagged error | An unmapped throw is a defect |
| `UnknownError` | interface | `platform` | `new Error(message, { cause })`; in practice `airlock({ classify: mapError })(f)` forces a mapping to a tagged error | An unmapped throw is a defect |
| `UnknownError` | const | `platform` | `new Error(message, { cause })`; in practice `airlock({ classify: mapError })(f)` forces a mapping to a tagged error | An unmapped throw is a defect |
| `annotate` | const | `not-needed` | `trace.getActiveSpan()?.setAttributes({ … })` (OpenTelemetry API) or fields on your `NamedError` error | No cause to annotate; context goes on OTel spans (`@better-effect/opentelemetry`) |
| `reasonAnnotations` | const | `not-needed` | `trace.getActiveSpan()?.setAttributes({ … })` (OpenTelemetry API) or fields on your `NamedError` error | No cause to annotate; context goes on OTel spans (`@better-effect/opentelemetry`) |
| `annotations` | const | `not-needed` | `trace.getActiveSpan()?.setAttributes({ … })` (OpenTelemetry API) or fields on your `NamedError` error | No cause to annotate; context goes on OTel spans (`@better-effect/opentelemetry`) |
| `StackTrace` | class | `not-needed` | `error.stack` | Native async stacks need no captured-frame annotation (QG-02) |
| `InterruptorStackTrace` | class | `not-needed` | `error.stack` | Native async stacks need no captured-frame annotation (QG-02) |

## You already have this
A tree of reasons why things went wrong. In practice exactly one thing went wrong, and it has a stack trace.

**Built into the language or runtime (`platform`, 21)**

- `Cause.Die` → a thrown `Error` (defect) with its native stack
- `Cause.Interrupt` → `AbortSignal` abort with `signal.reason`
- `Cause.die` → `throw new Error(message, { cause })`
- `Cause.interrupt` → `controller.abort(reason)`
- `Cause.combine` → `new AggregateError([e1, e2])`
- `Cause.prettyErrors`, `Cause.pretty` → native `error.stack` and `Error.cause`; `console.error(error)` / `node:util` `inspect`
- `Cause.isDone`, `Cause.DoneTypeId`, `Cause.Done`, `Cause.done` → iterator protocol `{ done: true, value }`; closing a `@better-effect/sync` `channel`
- `Cause.IllegalArgumentErrorTypeId`, `Cause.isIllegalArgumentError`, `Cause.IllegalArgumentError` → thrown `RangeError` / `TypeError`
- `Cause.UnknownErrorTypeId`, `Cause.isUnknownError`, `Cause.UnknownError` → `new Error(message, { cause })`; in practice `airlock({ classify: mapError })(f)` forces a mapping to a tagged error

**The concept is gone; this is what you write instead (`not-needed`, 28)**

- `Cause.TypeId`, `Cause.ReasonTypeId` → nothing to write: delete the import
- `Cause.Cause` → `settle` outcome in `@better-effect/core` (`kind: 'ok' | 'failure' | 'defect' | 'aborted'`)
- `Cause.isCause`, `Cause.isReason` → `'kind' in outcome` (it is a plain union from `settle`)
- `Cause.Reason` → the `kind` discriminant of the `settle` outcome
- `Cause.Cause`, `Cause.Reason` → `Extract<Settled<A, E>, { kind: 'failure' }>['error']` if you need the error type of an outcome
- `Cause.fromReasons`, `Cause.empty`, `Cause.makeFailReason`, `Cause.makeDieReason`, `Cause.makeInterruptReason` → `fail(error)` for a failure, `throw error` for a defect, `controller.abort(reason)` for an abort
- `Cause.interruptors`, `Cause.filterInterruptors` → `signal.reason` (set it yourself: `controller.abort({ by: 'shutdown' })`)
- `Cause.isNoSuchElementError`, `Cause.NoSuchElementErrorTypeId`, `Cause.NoSuchElementError` → absence is `undefined`; declare an own `NamedError('NotFound')` where it is a domain error
- `Cause.AsyncFiberErrorTypeId`, `Cause.isAsyncFiberError`, `Cause.AsyncFiberError` → nothing to write: `await run(op, deps)`; there is no synchronous run to get wrong
- `Cause.annotate`, `Cause.reasonAnnotations`, `Cause.annotations` → `trace.getActiveSpan()?.setAttributes({ … })` (OpenTelemetry API) or fields on your `NamedError` error
- `Cause.StackTrace`, `Cause.InterruptorStackTrace` → `error.stack`

## Use these instead
The cause tree is replaced by a thing the language has had since ES3: an error with a stack.

- Nothing to install: `Error` with `cause`, `AggregateError`, `AbortSignal.reason`, and `settle` from `@better-effect/core`.
- [@opentelemetry/api](https://www.npmjs.com/package/@opentelemetry/api): Record failures on spans (`span.recordException`, `setStatus`). The standard better-effect already targets (CC-07); Apache-2.0.
- [serialize-error](https://www.npmjs.com/package/serialize-error): Turn an error and its `cause` chain into plain JSON. For logs and queues; no opinion about how the error was produced; MIT.

## Notes and gaps
- `Cause` is banned vocabulary (CC-08). Mapping of the three reason kinds: Fail → `{ ok: false, error }`; Die → a thrown `Error` with its native stack; Interrupt → the signal's abort reason. Concurrent failures surface as `AggregateError` (CC-01).
- Where upstream code inspects a cause for compensation (R3: `hasInterruptsOnly`, `squash`), better-effect uses the `settle` outcome `kind` (and `causeOf(outcome)` for the value): `'ok' | 'failure' | 'defect' | 'aborted'` (B-04). Field naming follows the sibling batch C09 (`kind`).
- Q-C08-01 (open): what does `timeout(op, ms)` produce when no `orElse` is given? Option A: a typed `TimeoutError` tagged error added to `E` (a new `@better-effect/core` export, compile-time visible, `recover`-able). Option B: the run counts as aborted with the platform `DOMException` named `TimeoutError` from `AbortSignal.timeout` as reason (no new export, but invisible in `E`). G1 only shows the `orElse` form.
- Design-doc inconsistency to resolve: G2 3.2/5.2 write `settle(op)`, while R3 section 3 writes `settle(use(…))` (a promise argument). The two shapes cannot both hold; this file assumes `settle` accepts an Op and is awaited through the body.
- Pretty-printing and stack annotations are not rebuilt: defects keep native stacks (QG-02) and standard `Error.cause` chains, which error trackers already understand (DL-27).

---
<!-- file: api/packages/effect/Channel.md -->

# packages/effect/Channel → better-effect
Upstream purpose: The low-level substrate under Stream and Sink: a pull-based, chunked, bidirectional pipeline stage with typed outputs, errors, terminal value and typed upstream inputs, plus a very large operator set (constructors, mapping, merging, error handling, buffering, text codecs, Web Streams bridges, run functions).
Module disposition: not-needed → no channel abstraction; sources are `AsyncIterable<T>` / `ReadableStream<T>`, transforms are async generators or `TransformStream`, sinks are `WritableStream` or a `for await` loop, with the small operator set of `@better-effect/stream` on top (DL-03)
Package fate: see package summary

## Exports (163)
| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `TypeId` | type | `not-needed` | `Symbol.asyncIterator in value` is the whole type test; variance comes free with `AsyncIterable<T>` | Brands, unification and variance helpers of a type that does not exist |
| `TypeId` | const | `not-needed` | `Symbol.asyncIterator in value` is the whole type test; variance comes free with `AsyncIterable<T>` | Brands, unification and variance helpers of a type that does not exist |
| `isChannel` | const | `not-needed` | `Symbol.asyncIterator in value` is the whole type test; variance comes free with `AsyncIterable<T>` | Brands, unification and variance helpers of a type that does not exist |
| `Channel` | interface | `standard` | `AsyncIterable<T>` (source), `TransformStream<I, O>` or `(src: AsyncIterable<I>) => AsyncIterable<O>` (transform) | No own pipeline type (DL-03) |
| `ChannelUnify` | interface | `not-needed` | `Symbol.asyncIterator in value` is the whole type test; variance comes free with `AsyncIterable<T>` | Brands, unification and variance helpers of a type that does not exist |
| `ChannelUnifyIgnore` | interface | `not-needed` | `Symbol.asyncIterator in value` is the whole type test; variance comes free with `AsyncIterable<T>` | Brands, unification and variance helpers of a type that does not exist |
| `Variance` | interface | `not-needed` | `Symbol.asyncIterator in value` is the whole type test; variance comes free with `AsyncIterable<T>` | Brands, unification and variance helpers of a type that does not exist |
| `VarianceStruct` | interface | `not-needed` | `Symbol.asyncIterator in value` is the whole type test; variance comes free with `AsyncIterable<T>` | Brands, unification and variance helpers of a type that does not exist |
| `fromTransform` | const | `not-needed` | pulling is `iterator.next()` on the async iterator | Interpreter-level plumbing with no counterpart |
| `transformPull` | const | `not-needed` | pulling is `iterator.next()` on the async iterator | Interpreter-level plumbing with no counterpart |
| `fromPull` | const | `not-needed` | pulling is `iterator.next()` on the async iterator | Interpreter-level plumbing with no counterpart |
| `fromTransformBracket` | const | `not-needed` | pulling is `iterator.next()` on the async iterator | Interpreter-level plumbing with no counterpart |
| `toTransform` | const | `not-needed` | pulling is `iterator.next()` on the async iterator | Interpreter-level plumbing with no counterpart |
| `DefaultChunkSize` | const | `not-needed` | Web Streams `highWaterMark` where buffering is wanted | No implicit chunking |
| `callback` | const | `platform` | `new ReadableStream({ start(controller) { … }, cancel() { … } })` | `controller.desiredSize` gives backpressure; `cancel` is the cleanup hook |
| `callbackArray` | const | `not-needed` | the element-wise counterpart in this table; explicit grouping with `@better-effect/stream` `batch` | Chunk-array variants disappear with implicit chunking |
| `suspend` | const | `platform` | an async generator function (already lazy) |  |
| `acquireUseRelease` | const | `platform` | `await using res = …` (or `try/finally`) inside the async generator | Runs on normal end, throw and early `return()` of the consumer (CC-05) |
| `acquireRelease` | const | `platform` | `await using res = …` (or `try/finally`) inside the async generator | Runs on normal end, throw and early `return()` of the consumer (CC-05) |
| `fromIterator` | const | `platform` | any `Iterable` works with `for await`; `ReadableStream.from(iterable)` when a stream object is needed |  |
| `fromArray` | const | `platform` | any `Iterable` works with `for await`; `ReadableStream.from(iterable)` when a stream object is needed |  |
| `fromChunk` | const | `platform` | a plain array (see Chunk) |  |
| `fromIteratorArray` | const | `not-needed` | the element-wise counterpart in this table; explicit grouping with `@better-effect/stream` `batch` | Chunk-array variants disappear with implicit chunking |
| `fromIterable` | const | `platform` | any `Iterable` works with `for await`; `ReadableStream.from(iterable)` when a stream object is needed |  |
| `fromIterableArray` | const | `not-needed` | the element-wise counterpart in this table; explicit grouping with `@better-effect/stream` `batch` | Chunk-array variants disappear with implicit chunking |
| `succeed` | const | `platform` | `async function* () { yield value }` |  |
| `end` | const | `platform` | `return value` from the generator | Terminal values are generator return values; rarely used |
| `endSync` | const | `platform` | `return value` from the generator | Terminal values are generator return values; rarely used |
| `sync` | const | `platform` | `async function* () { yield value }` |  |
| `empty` | const | `platform` | `ReadableStream.from([])` / generator that returns immediately |  |
| `never` | const | `platform` | generator that awaits the abort of `signal` |  |
| `fail` | const | `open` | Q-C08-10: how does a stream end with a typed failure? | See notes |
| `failSync` | const | `open` | Q-C08-10: how does a stream end with a typed failure? | See notes |
| `failCause` | const | `not-needed` | `throw defect` inside the generator | No Cause (DL-27) |
| `failCauseSync` | const | `not-needed` | `throw defect` inside the generator | No Cause (DL-27) |
| `die` | const | `platform` | `throw` inside the generator | Defect |
| `fromEffect` | const | `core` | `async function* () { yield await use(op) }` inside an op body (omit the `yield` to only run it) | `use` keeps the typed-failure rules of the enclosing op |
| `fromEffectDone` | const | `core` | `return await use(op)` in the generator |  |
| `fromEffectDrain` | const | `core` | `async function* () { yield await use(op) }` inside an op body (omit the `yield` to only run it) | `use` keeps the typed-failure rules of the enclosing op |
| `fromEffectTake` | const | `not-needed` | `const { value, done } = await it.next()`: the iterator result is the envelope | `Take` (value/end/failure envelope) has no counterpart; iterator results already carry value or done |
| `fromQueue` | const | `package` | a `@better-effect/sync` `channel` is consumed with `for await (const x of ch)` | Assumes `channel` implements `AsyncIterable` (to confirm in `@better-effect/sync` design) |
| `fromQueueArray` | const | `not-needed` | the element-wise counterpart in this table; explicit grouping with `@better-effect/stream` `batch` | Chunk-array variants disappear with implicit chunking |
| `identity` | const | `standard` | `new TransformStream()` |  |
| `fromSubscription` | const | `package` | `@better-effect/sync` `channel` per subscriber, consumed with `for await` | G1 folds PubSub into `channel`; fan-out to several subscribers is the open point in that module's batch |
| `fromSubscriptionArray` | const | `not-needed` | the element-wise counterpart in this table; explicit grouping with `@better-effect/stream` `batch` | Chunk-array variants disappear with implicit chunking |
| `fromPubSub` | const | `package` | `@better-effect/sync` `channel` per subscriber, consumed with `for await` | G1 folds PubSub into `channel`; fan-out to several subscribers is the open point in that module's batch |
| `fromPubSubArray` | const | `not-needed` | the element-wise counterpart in this table; explicit grouping with `@better-effect/stream` `batch` | Chunk-array variants disappear with implicit chunking |
| `fromPubSubTake` | const | `not-needed` | `const { value, done } = await it.next()`: the iterator result is the envelope | `Take` (value/end/failure envelope) has no counterpart; iterator results already carry value or done |
| `fromSchedule` | const | `package` | async generator that `await sleep(delay)` per step with delays from a `@better-effect/schedule` policy | Ambient `sleep` keeps it testable with `fakeClock` |
| `fromReadableStream` | const | `standard` | `ReadableStream` is async-iterable: `for await (const chunk of stream)`; `stream.values({ preventCancel })` | Web Streams |
| `pullIntoWritableStream` | const | `standard` | `readable.pipeTo(writable, { signal })` | Web Streams |
| `fromWritableStream` | const | `standard` | `readable.pipeTo(writable, { signal })` | Web Streams |
| `fromTransformStream` | const | `standard` | `readable.pipeThrough(transform, { signal })` | Web Streams |
| `fromAsyncIterable` | const | `platform` | the async iterable itself | No conversion step |
| `fromAsyncIterableArray` | const | `not-needed` | the element-wise counterpart in this table; explicit grouping with `@better-effect/stream` `batch` | Chunk-array variants disappear with implicit chunking |
| `map` | const | `package` | `@better-effect/stream` `map` (N-C08-05) | Async iterator helpers are not shipped in engines yet |
| `mapDone` | const | `not-needed` | `async function* () { const done = yield* inner(); return f(done); }` | Terminal values are rarely used outside the upstream internals R-B: concrete replacement added (thin target). |
| `mapDoneEffect` | const | `not-needed` | wrap the generator and transform its return value | Terminal values are rarely used outside the upstream internals |
| `mapEffect` | const | `package` | `@better-effect/stream` `mapOp(stream, f, { concurrency })` (N-C08-05) |  |
| `mapInput` | const | `not-needed` | compose transforms: `g(f(source))` or `pipeThrough` | No typed upstream-input side on a source |
| `mapInputError` | const | `not-needed` | compose transforms: `g(f(source))` or `pipeThrough` | No typed upstream-input side on a source |
| `tap` | const | `package` | `@better-effect/stream` `tap` (N-C08-05) |  |
| `flatMap` | const | `platform` | nested `for await` + `yield*` in an async generator | Name banned in the public API (CC-08) |
| `concatWith` | const | `platform` | `async function* () { yield* a; yield* b }` |  |
| `concat` | const | `platform` | `async function* () { yield* a; yield* b }` |  |
| `combine` | const | `not-needed` | write the stateful pull loop directly over two iterators | Low-level primitive behind zip/merge |
| `orElseIfEmpty` | const | `platform` | generator with a `seen` flag, `yield* fallback` when nothing was produced |  |
| `flatten` | const | `platform` | nested `for await` + `yield*` in an async generator | Name banned in the public API (CC-08) |
| `flattenArray` | const | `not-needed` | the element-wise counterpart in this table; explicit grouping with `@better-effect/stream` `batch` | Chunk-array variants disappear with implicit chunking |
| `flattenTake` | const | `not-needed` | `const { value, done } = await it.next()`: the iterator result is the envelope | `Take` (value/end/failure envelope) has no counterpart; iterator results already carry value or done |
| `drain` | const | `package` | `@better-effect/stream` `drain` (N-C08-05) → `Op`; or `for await (const _ of s) {}` |  |
| `repeat` | const | `platform` | `while (!signal.aborted) yield* make()` in a generator |  |
| `forever` | const | `platform` | `while (!signal.aborted) yield* make()` in a generator |  |
| `schedule` | const | `package` | `@better-effect/stream` `throttle` (N-C08-05) with a `@better-effect/schedule` policy for the spacing |  |
| `filter` | const | `package` | `@better-effect/stream` `filter` (N-C08-05) |  |
| `filterMap` | const | `package` | `@better-effect/stream` `filter` + `map` | No `Filter` type |
| `filterEffect` | const | `package` | `@better-effect/stream` `mapOp` followed by `filter` |  |
| `filterMapEffect` | const | `package` | `@better-effect/stream` `mapOp` followed by `filter` |  |
| `filterArray` | const | `not-needed` | the element-wise counterpart in this table; explicit grouping with `@better-effect/stream` `batch` | Chunk-array variants disappear with implicit chunking |
| `filterMapArray` | const | `not-needed` | the element-wise counterpart in this table; explicit grouping with `@better-effect/stream` `batch` | Chunk-array variants disappear with implicit chunking |
| `filterArrayEffect` | const | `not-needed` | the element-wise counterpart in this table; explicit grouping with `@better-effect/stream` `batch` | Chunk-array variants disappear with implicit chunking |
| `filterMapArrayEffect` | const | `not-needed` | the element-wise counterpart in this table; explicit grouping with `@better-effect/stream` `batch` | Chunk-array variants disappear with implicit chunking |
| `mapAccum` | const | `package` | `@better-effect/stream` `scan` (N-C08-05) |  |
| `scan` | const | `package` | `@better-effect/stream` `scan` (N-C08-05) |  |
| `scanEffect` | const | `package` | `@better-effect/stream` `scan` with an async reducer |  |
| `catchCause` | const | `platform` | `try/catch` around `yield*` in the async generator | Defects are throws; no Cause |
| `catchDefect` | const | `platform` | `try/catch` around `yield*` in the async generator | Defects are throws; no Cause |
| `tapCause` | const | `platform` | `try/catch` around `yield*` in the async generator | Defects are throws; no Cause |
| `catchCauseIf` | const | `platform` | `try/catch` around `yield*` in the async generator | Defects are throws; no Cause |
| `catchCauseFilter` | const | `platform` | `try/catch` around `yield*` in the async generator | Defects are throws; no Cause |
| `catch` | re-export | `open` | Q-C08-10: typed stream failures decide whether these are `@better-effect/stream` operators or `recover`/`mapError` on the consuming op | See notes |
| `tapError` | const | `open` | Q-C08-10: typed stream failures decide whether these are `@better-effect/stream` operators or `recover`/`mapError` on the consuming op | See notes |
| `catchIf` | const | `open` | Q-C08-10: typed stream failures decide whether these are `@better-effect/stream` operators or `recover`/`mapError` on the consuming op | See notes |
| `catchFilter` | const | `open` | Q-C08-10: typed stream failures decide whether these are `@better-effect/stream` operators or `recover`/`mapError` on the consuming op | See notes |
| `catchTag` | const | `open` | Q-C08-10: typed stream failures decide whether these are `@better-effect/stream` operators or `recover`/`mapError` on the consuming op | See notes |
| `catchReason` | const | `not-needed` | `switch (error.reason.name)` in the handler | Nested-reason helpers are sugar over a plain switch |
| `catchReasons` | const | `not-needed` | `switch (error.reason.name)` in the handler | Nested-reason helpers are sugar over a plain switch |
| `unwrapReason` | const | `not-needed` | `switch (error.reason.name)` in the handler | Nested-reason helpers are sugar over a plain switch |
| `mapError` | const | `open` | Q-C08-10: typed stream failures decide whether these are `@better-effect/stream` operators or `recover`/`mapError` on the consuming op | See notes |
| `orDie` | const | `open` | Q-C08-10: typed stream failures decide whether these are `@better-effect/stream` operators or `recover`/`mapError` on the consuming op | See notes |
| `ignore` | const | `open` | Q-C08-10: typed stream failures decide whether these are `@better-effect/stream` operators or `recover`/`mapError` on the consuming op | See notes |
| `ignoreCause` | const | `platform` | `try/catch` around `yield*` in the async generator | Defects are throws; no Cause |
| `retry` | const | `package` | `@better-effect/schedule` `retry` around the op that opens and consumes the stream | Resuming mid-stream is not offered; re-open from a cursor in user code |
| `switchMap` | const | `package` | `@better-effect/stream` `switchMap` (N-C08-05) | Aborts the previous inner stream through its signal |
| `mergeAll` | const | `package` | `@better-effect/stream` `merge(streams, { concurrency })` (N-C08-05) |  |
| `HaltStrategy` | type | `package` | option of `@better-effect/stream` `merge`: `{ until: 'all' \| 'first' }` (N-C08-05) |  |
| `merge` | const | `package` | `@better-effect/stream` `merge(streams, { concurrency })` (N-C08-05) |  |
| `mergeEffect` | const | `core` | `scope(async (group) => { group.spawn(op); for await (…) … }, { onExit: 'abort' })` | Side op lives in the same scope as the consumer |
| `splitLines` | const | `package` | `@better-effect/stream` `splitLines` (N-C08-05) | A `TransformStream` usable with `pipeThrough` |
| `decodeText` | const | `standard` | `new TextDecoderStream()` | Encoding Standard |
| `encodeText` | const | `standard` | `new TextEncoderStream()` | Encoding Standard |
| `pipeTo` | const | `standard` | `readable.pipeThrough(transform).pipeTo(writable, { signal })` | Web Streams |
| `pipeToOrFail` | const | `standard` | `readable.pipeThrough(transform).pipeTo(writable, { signal })` | Web Streams |
| `hasUpstreamFailure` | const | `not-needed` | `try { yield* upstream } catch (e) { … }` in the downstream generator | Bookkeeping for the upstream-error type parameter, which does not exist |
| `upstreamFailureToDefect` | const | `not-needed` | `try { yield* upstream } catch (e) { … }` in the downstream generator | Bookkeeping for the upstream-error type parameter, which does not exist |
| `unwrapUpstreamFailure` | const | `not-needed` | `try { yield* upstream } catch (e) { … }` in the downstream generator | Bookkeeping for the upstream-error type parameter, which does not exist |
| `restoreUpstreamFailure` | const | `not-needed` | `try { yield* upstream } catch (e) { … }` in the downstream generator | Bookkeeping for the upstream-error type parameter, which does not exist |
| `unwrap` | const | `platform` | generator that awaits the setup, then `yield*` the resulting iterable |  |
| `scoped` | const | `platform` | `await using res = …` (or `try/finally`) inside the async generator | Runs on normal end, throw and early `return()` of the consumer (CC-05) |
| `embedInput` | const | `not-needed` | compose transforms: `g(f(source))` or `pipeThrough` | No typed upstream-input side on a source |
| `buffer` | const | `package` | `@better-effect/stream` `buffer(stream, { capacity, overflow })` (N-C08-05); for Web Streams a queuing strategy `highWaterMark` | Strategies mirror `@better-effect/sync` `channel` (bounded, sliding, dropping) |
| `bufferArray` | const | `not-needed` | the element-wise counterpart in this table; explicit grouping with `@better-effect/stream` `batch` | Chunk-array variants disappear with implicit chunking |
| `interruptWhen` | const | `package` | `@better-effect/stream` `takeUntil(stream, signal)` (N-C08-05); sources also receive the op's `signal` | CC-02 takeUntil(src, signal) aborts the in-flight pull; finishing the current element first is the loop recipe (B-Stream-coreconc04-51/52). |
| `haltWhen` | const | `package` | `@better-effect/stream` `takeUntil(stream, signal)` (N-C08-05); sources also receive the op's `signal` | CC-02 takeUntil(src, signal) aborts the in-flight pull; finishing the current element first is the loop recipe (B-Stream-coreconc04-51/52). |
| `onError` | const | `platform` | `try/catch/finally` inside the async generator |  |
| `onExit` | const | `platform` | `try/catch/finally` inside the async generator |  |
| `onStart` | const | `platform` | code before the first `yield` |  |
| `onFirst` | const | `platform` | generator with a `first` flag |  |
| `onEnd` | const | `platform` | `try/catch/finally` inside the async generator |  |
| `ensuring` | const | `platform` | `try/catch/finally` inside the async generator |  |
| `contextWith` | const | `not-needed` | the generator closes over `deps` of the enclosing op body | No requirements channel on streams (CC-03) |
| `provideContext` | const | `not-needed` | the generator closes over `deps` of the enclosing op body | No requirements channel on streams (CC-03) |
| `provideService` | const | `not-needed` | the generator closes over `deps` of the enclosing op body | No requirements channel on streams (CC-03) |
| `provideServiceEffect` | const | `not-needed` | the generator closes over `deps` of the enclosing op body | No requirements channel on streams (CC-03) |
| `provide` | const | `not-needed` | the generator closes over `deps` of the enclosing op body | No requirements channel on streams (CC-03) |
| `updateContext` | const | `not-needed` | the generator closes over `deps` of the enclosing op body | No requirements channel on streams (CC-03) |
| `updateService` | const | `not-needed` | the generator closes over `deps` of the enclosing op body | No requirements channel on streams (CC-03) |
| `withSpan` | const | `package` | `@better-effect/opentelemetry` `traced(name, op)` around the op that consumes the stream | One span per consumption |
| `Do` | const | `not-needed` | `const a = …; const b = …` inside the generator | Do-notation; local `const` in a generator |
| `let` | re-export | `not-needed` | `const a = …; const b = …` inside the generator | Do-notation; local `const` in a generator |
| `bind` | const | `not-needed` | `const a = …; const b = …` inside the generator | Do-notation; local `const` in a generator |
| `bindTo` | const | `not-needed` | `const a = …; const b = …` inside the generator | Do-notation; local `const` in a generator |
| `runCount` | const | `platform` | `for await` loop with a counter |  |
| `runDrain` | const | `package` | `@better-effect/stream` `drain` (N-C08-05) → `Op`; or `for await (const _ of s) {}` |  |
| `runForEach` | const | `package` | `@better-effect/stream` `forEach(stream, f)` (N-C08-05) → `Op`; or a `for await` loop in the body |  |
| `runForEachWhile` | const | `platform` | `for await` loop with `break` | `break` calls the iterator's `return()`, releasing resources |
| `mkUint8Array` | const | `standard` | `new Uint8Array(await new Response(readable).arrayBuffer())` | Fetch standard body mixin |
| `runCollect` | const | `package` | `@better-effect/stream` `collect(stream)` (N-C08-05) → `Op<T[]>`; or `Array.fromAsync(stream)` |  |
| `runHead` | const | `platform` | `for await (const x of s) return x` |  |
| `runLast` | const | `platform` | `for await` loop keeping the last value |  |
| `runFold` | const | `platform` | `for await` loop with an accumulator (use `await use(op)` for the effectful step) |  |
| `runFoldEffect` | const | `platform` | `for await` loop with an accumulator (use `await use(op)` for the effectful step) |  |
| `toPull` | const | `not-needed` | pulling is `iterator.next()` on the async iterator | Interpreter-level plumbing with no counterpart |
| `toPullScoped` | const | `not-needed` | pulling is `iterator.next()` on the async iterator | Interpreter-level plumbing with no counterpart |
| `runIntoQueue` | const | `package` | `for await (const x of s) await ch.send(x)` into a `@better-effect/sync` `channel`, spawned in a `scope` | Bounded channel gives backpressure |
| `runIntoQueueArray` | const | `not-needed` | the element-wise counterpart in this table; explicit grouping with `@better-effect/stream` `batch` | Chunk-array variants disappear with implicit chunking |
| `toQueue` | const | `package` | `for await (const x of s) await ch.send(x)` into a `@better-effect/sync` `channel`, spawned in a `scope` | Bounded channel gives backpressure |
| `toQueueArray` | const | `not-needed` | the element-wise counterpart in this table; explicit grouping with `@better-effect/stream` `batch` | Chunk-array variants disappear with implicit chunking |
| `toPubSub` | const | `package` | `for await (const x of s) await ch.send(x)` into a `@better-effect/sync` `channel`, spawned in a `scope` | Bounded channel gives backpressure |
| `runIntoPubSub` | const | `package` | `for await (const x of s) await ch.send(x)` into a `@better-effect/sync` `channel`, spawned in a `scope` | Bounded channel gives backpressure |
| `toPubSubArray` | const | `not-needed` | the element-wise counterpart in this table; explicit grouping with `@better-effect/stream` `batch` | Chunk-array variants disappear with implicit chunking |
| `runIntoPubSubArray` | const | `not-needed` | the element-wise counterpart in this table; explicit grouping with `@better-effect/stream` `batch` | Chunk-array variants disappear with implicit chunking |
| `toPubSubTake` | const | `not-needed` | `const { value, done } = await it.next()`: the iterator result is the envelope | `Take` (value/end/failure envelope) has no counterpart; iterator results already carry value or done |

## You already have this
One hundred and sixty-three exports to say "an async iterable, but ours".

**Built into the language or runtime (`platform`, 43)**

- `Channel.callback` → `new ReadableStream({ start(controller) { … }, cancel() { … } })`
- `Channel.suspend` → an async generator function (already lazy)
- `Channel.acquireUseRelease`, `Channel.acquireRelease`, `Channel.scoped` → `await using res = …` (or `try/finally`) inside the async generator
- `Channel.fromIterator`, `Channel.fromArray`, `Channel.fromIterable` → any `Iterable` works with `for await`; `ReadableStream.from(iterable)` when a stream object is needed
- `Channel.fromChunk` → a plain array (see Chunk)
- `Channel.succeed`, `Channel.sync` → `async function* () { yield value }`
- `Channel.end`, `Channel.endSync` → `return value` from the generator
- `Channel.empty` → `ReadableStream.from([])` / generator that returns immediately
- `Channel.never` → generator that awaits the abort of `signal`
- `Channel.die` → `throw` inside the generator
- `Channel.fromAsyncIterable` → the async iterable itself
- `Channel.flatMap`, `Channel.flatten` → nested `for await` + `yield*` in an async generator
- `Channel.concatWith`, `Channel.concat` → `async function* () { yield* a; yield* b }`
- `Channel.orElseIfEmpty` → generator with a `seen` flag, `yield* fallback` when nothing was produced
- `Channel.repeat`, `Channel.forever` → `while (!signal.aborted) yield* make()` in a generator
- `Channel.catchCause`, `Channel.catchDefect`, `Channel.tapCause`, `Channel.catchCauseIf`, `Channel.catchCauseFilter`, `Channel.ignoreCause` → `try/catch` around `yield*` in the async generator
- `Channel.unwrap` → generator that awaits the setup, then `yield*` the resulting iterable
- `Channel.onError`, `Channel.onExit`, `Channel.onEnd`, `Channel.ensuring` → `try/catch/finally` inside the async generator
- `Channel.onStart` → code before the first `yield`
- `Channel.onFirst` → generator with a `first` flag
- `Channel.runCount` → `for await` loop with a counter
- `Channel.runForEachWhile` → `for await` loop with `break`
- `Channel.runHead` → `for await (const x of s) return x`
- `Channel.runLast` → `for await` loop keeping the last value
- `Channel.runFold`, `Channel.runFoldEffect` → `for await` loop with an accumulator (use `await use(op)` for the effectful step)

**Covered by an open standard (`standard`, 11)**

- `Channel.Channel` → `AsyncIterable<T>` (source), `TransformStream<I, O>` or `(src: AsyncIterable<I>) => AsyncIterable<O>` (transform)
- `Channel.identity` → `new TransformStream()`
- `Channel.fromReadableStream` → `ReadableStream` is async-iterable: `for await (const chunk of stream)`; `stream.values({ preventCancel })`
- `Channel.pullIntoWritableStream`, `Channel.fromWritableStream` → `readable.pipeTo(writable, { signal })`
- `Channel.fromTransformStream` → `readable.pipeThrough(transform, { signal })`
- `Channel.decodeText` → `new TextDecoderStream()`
- `Channel.encodeText` → `new TextEncoderStream()`
- `Channel.pipeTo`, `Channel.pipeToOrFail` → `readable.pipeThrough(transform).pipeTo(writable, { signal })`
- `Channel.mkUint8Array` → `new Uint8Array(await new Response(readable).arrayBuffer())`

**The concept is gone; this is what you write instead (`not-needed`, 62)**

- `Channel.TypeId`, `Channel.isChannel`, `Channel.ChannelUnify`, `Channel.ChannelUnifyIgnore`, `Channel.Variance`, `Channel.VarianceStruct` → `Symbol.asyncIterator in value` is the whole type test; variance comes free with `AsyncIterable<T>`
- `Channel.fromTransform`, `Channel.transformPull`, `Channel.fromPull`, `Channel.fromTransformBracket`, `Channel.toTransform`, `Channel.toPull`, `Channel.toPullScoped` → pulling is `iterator.next()` on the async iterator
- `Channel.DefaultChunkSize` → Web Streams `highWaterMark` where buffering is wanted
- `Channel.callbackArray`, `Channel.fromIteratorArray`, `Channel.fromIterableArray`, `Channel.fromQueueArray`, `Channel.fromSubscriptionArray`, `Channel.fromPubSubArray`, `Channel.fromAsyncIterableArray`, `Channel.flattenArray`, `Channel.filterArray`, `Channel.filterMapArray`, `Channel.filterArrayEffect`, `Channel.filterMapArrayEffect`, `Channel.bufferArray`, `Channel.runIntoQueueArray`, `Channel.toQueueArray`, `Channel.toPubSubArray`, `Channel.runIntoPubSubArray` → the element-wise counterpart in this table; explicit grouping with `@better-effect/stream` `batch`
- `Channel.failCause`, `Channel.failCauseSync` → `throw defect` inside the generator
- `Channel.fromEffectTake`, `Channel.fromPubSubTake`, `Channel.flattenTake`, `Channel.toPubSubTake` → `const { value, done } = await it.next()`: the iterator result is the envelope
- `Channel.mapDone`, `Channel.mapDoneEffect` → wrap the generator and transform its return value
- `Channel.mapInput`, `Channel.mapInputError`, `Channel.embedInput` → compose transforms: `g(f(source))` or `pipeThrough`
- `Channel.combine` → write the stateful pull loop directly over two iterators
- `Channel.catchReason`, `Channel.catchReasons`, `Channel.unwrapReason` → `switch (error.reason.name)` in the handler
- `Channel.hasUpstreamFailure`, `Channel.upstreamFailureToDefect`, `Channel.unwrapUpstreamFailure`, `Channel.restoreUpstreamFailure` → `try { yield* upstream } catch (e) { … }` in the downstream generator
- `Channel.contextWith`, `Channel.provideContext`, `Channel.provideService`, `Channel.provideServiceEffect`, `Channel.provide`, `Channel.updateContext`, `Channel.updateService` → the generator closes over `deps` of the enclosing op body
- `Channel.Do`, `Channel.let`, `Channel.bind`, `Channel.bindTo` → `const a = …; const b = …` inside the generator

## Use these instead
The platform ships two streaming primitives already. A third was not on anyone's wish list.

- Nothing to install: async generators, `for await`, `ReadableStream` / `TransformStream` / `WritableStream`, `TextDecoderStream`, `Array.fromAsync`; operators from `@better-effect/stream`.
- [p-map](https://www.npmjs.com/package/p-map): Map over an (async) iterable with a concurrency limit and `AbortSignal`. A stop-gap for `mapOp` until `@better-effect/stream` ships; plain promises; MIT.
- [web-streams-polyfill](https://www.npmjs.com/package/web-streams-polyfill): Web Streams for older runtimes. Only if a target lacks `ReadableStream.from` or async iteration of streams; MIT.

## Notes and gaps
- `Channel` exists upstream because Stream and Sink need one shared interpreter-level primitive. With platform iteration that layer has no job: pulling is `iterator.next()`, ending is `{ done: true }`, cleanup is `finally` / `await using` inside an async generator, backpressure is the consumer not asking for the next element (or Web Streams `highWaterMark`).
- N-C08-05 (new-in-be, clarification of an existing package): G2 gives `@better-effect/stream` only as "operators with `signal` and backpressure". This mapping needs the list pinned. Proposed set, all taking and returning `AsyncIterable`: `map`, `filter`, `tap`, `mapOp(stream, f, { concurrency })` (run an Op per element), `scan`, `merge`, `switchMap`, `buffer`, `batch`, `throttle`, `takeUntil(signal)`, `splitLines`; terminal ops returning an `Op`: `collect`, `forEach`, `drain`. Everything else in this table is a platform idiom.
- Q-C08-10 (open): how are expected failures typed in `@better-effect/stream`? Async iterables can only throw, and a throw is a defect in better-effect (CC-01). Options: (a) elements are `Result<T, E>` and operators pass failures through; (b) a thin `Stream<T, E>` type carries `E`, and only the terminal ops (`collect`, `forEach`) return `Op<…, E>`; (c) streams are untyped in `E` and typed errors exist only around the op that consumes the stream. This decides every `catch*` / `mapError` row below.
- Upstream's array-chunk variants (`*Array`) exist because channels move arrays for speed. Without implicit chunking there is one variant; explicit batching is `batch`.
- Requirements (`provide*`, `contextWith`) need no stream operators: a stream is created inside an op body and closes over that body's `deps` (CC-03).
- `flatMap` is banned in the public API (CC-08); sequential flattening is nested `for await` + `yield*` in an async generator.

---
<!-- file: api/packages/effect/ChannelSchema.md -->

# packages/effect/ChannelSchema → better-effect
Upstream purpose: Glue between Channel and Schema: channels that encode or decode every chunk through a schema, and wrappers that put a typed face on a bidirectional raw channel.
Module disposition: package → `@better-effect/stream` `mapOp` (name proposed, N-C08-05) combined with `@better-effect/schema` `decode(schema)`
Package fate: see package summary

## Exports (6)
| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `encode` | const | `open` | Q-C08-11: does `@better-effect/schema` offer an encode direction, given Standard Schema v1 validates one way only? | Without it: `map(stream, toWire)` with a plain function |
| `encodeUnknown` | const | `open` | Q-C08-11: does `@better-effect/schema` offer an encode direction, given Standard Schema v1 validates one way only? | Without it: `map(stream, toWire)` with a plain function |
| `decode` | const | `package` | `mapOp(stream, decode(schema))` from `@better-effect/stream` + `@better-effect/schema` | Element-wise, no implicit chunks |
| `decodeUnknown` | const | `package` | `mapOp(stream, decode(schema))` | Standard Schema input is `unknown` already; one variant |
| `duplex` | const | `not-needed` | decode on the readable side, map to wire on the writable side of a `{ readable, writable }` pair | No bidirectional channel type (Web Streams pair instead) |
| `duplexUnknown` | const | `not-needed` | decode on the readable side, map to wire on the writable side of a `{ readable, writable }` pair | No bidirectional channel type (Web Streams pair instead) |

## You already have this
**The concept is gone; this is what you write instead (`not-needed`, 2)**

- `ChannelSchema.duplex`, `ChannelSchema.duplexUnknown` → decode on the readable side, map to wire on the writable side of a `{ readable, writable }` pair

## Notes and gaps
- Decoding a stream is ordinary composition: map every element through the `decode(schema)` op. No dedicated module is needed.
- Q-C08-11 (open): Standard Schema v1 defines validation in one direction only. Is encoding (domain value → wire value) outside `@better-effect/schema` (plain mapper functions or validator-specific codecs), or does `@better-effect/schema` define an optional codec contract? The Schema batches will meet the same question; it is raised here because this module is the first to need `encode`.

---
<!-- file: api/packages/effect/Chunk.md -->

# packages/effect/Chunk → better-effect
Upstream purpose: An immutable, persistent sequence optimised for repeated append/concat, used as the element container of Stream/Channel, with an Array-like API.
Module disposition: not-needed → plain `readonly T[]` with native array methods (no implicit chunking in `@better-effect/stream`)
Package fate: see package summary

## Exports (81)
| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Chunk` | interface | `not-needed` | `readonly T[]` | No persistent sequence type |
| `NonEmptyChunk` | interface | `platform` | TS tuple type `readonly [T, ...T[]]` |  |
| `ChunkTypeLambda` | interface | `not-needed` | nothing to write: delete the import | No HKT encoding |
| `makeEquivalence` | const | `platform` | plain array; `a.length === b.length && a.every((x, i) => eq(x, b[i]))` |  |
| `isChunk` | const | `platform` | `Array.isArray(x)` |  |
| `empty` | const | `platform` | plain array; `[]` |  |
| `make` | const | `platform` | plain array; array literal `[a, b, c]` |  |
| `of` | const | `platform` | plain array; `[x]` |  |
| `fromIterable` | const | `platform` | plain array; `Array.from(iterable)` or `[...iterable]` |  |
| `toArray` | const | `not-needed` | nothing to write: it is already an array (`a` → `a`) | Conversions between Chunk and Array vanish; it is already an array |
| `toReadonlyArray` | const | `not-needed` | nothing to write: it is already an array (`a` → `a`) | Conversions between Chunk and Array vanish; it is already an array |
| `reverse` | const | `platform` | plain array; `a.toReversed()` |  |
| `get` | const | `platform` | plain array; `a.at(i)` / `a[i]` (typed `T \| undefined` under `noUncheckedIndexedAccess`) |  |
| `fromArrayUnsafe` | const | `not-needed` | nothing to write: it is already an array (`a` → `a`) | Conversions between Chunk and Array vanish; it is already an array |
| `fromNonEmptyArrayUnsafe` | const | `not-needed` | nothing to write: it is already an array (`a` → `a`) | Conversions between Chunk and Array vanish; it is already an array |
| `getUnsafe` | const | `platform` | plain array; `a[i]!` | Non-null assertion makes the risk visible |
| `append` | const | `platform` | plain array; `[...a, x]` |  |
| `prepend` | const | `platform` | plain array; `[x, ...a]` |  |
| `take` | const | `platform` | plain array; `a.slice(0, n)` (lazy: `a.values().take(n)`) |  |
| `drop` | const | `platform` | plain array; `a.slice(n)` (lazy: `a.values().drop(n)`) |  |
| `dropRight` | const | `platform` | plain array; `a.slice(0, Math.max(0, a.length - n))` |  |
| `dropWhile` | const | `platform` | plain array; `a.slice(i)` where `i = a.findIndex((x) => !pred(x))` (−1 means empty) |  |
| `prependAll` | const | `platform` | plain array; `[...b, ...a]` |  |
| `appendAll` | const | `platform` | plain array; `a.concat(b)` |  |
| `filterMap` | const | `platform` | plain array; `a.flatMap((x) => (keep(x) ? [f(x)] : []))` |  |
| `filter` | const | `platform` | plain array; `a.filter(pred)` |  |
| `filterMapWhile` | const | `platform` | plain array; `for…of` loop with `break` |  |
| `compact` | const | `platform` | plain array; `a.filter((x) => x != null)` | No Option |
| `flatMap` | const | `platform` | plain array; `a.flatMap(f)` | The CC-08 naming ban concerns Op combinators, not the built-in array method |
| `forEach` | const | `platform` | plain array; `for (const x of a) …` / `a.forEach(f)` |  |
| `flatten` | const | `platform` | plain array; `a.flat()` |  |
| `chunksOf` | const | `out-of-scope` | plain array; local helper or a collection-utility library (`chunk`) | No built-in; `@better-effect/stream` covers the streaming case with its batching operator |
| `intersection` | const | `platform` | plain array; `[...new Set(a).intersection(new Set(b))]` | ES2025 Set methods |
| `isEmpty` | const | `platform` | plain array; `a.length === 0` |  |
| `isNonEmpty` | const | `platform` | plain array; `a.length > 0` |  |
| `head` | const | `platform` | plain array; `a[0]` / `a.at(0)` |  |
| `headUnsafe` | const | `platform` | plain array; `a[0]!` |  |
| `headNonEmpty` | const | `platform` | plain array; `a[0]` / `a.at(0)` |  |
| `last` | const | `platform` | plain array; `a.at(-1)` |  |
| `lastUnsafe` | const | `platform` | plain array; `a.at(-1)!` |  |
| `lastNonEmpty` | const | `platform` | plain array; `a.at(-1)` |  |
| `Chunk` | namespace | `not-needed` | `T[number]` for the element type | Type helpers for the upstream API |
| `map` | const | `platform` | plain array; `a.map(f)` |  |
| `mapAccum` | const | `platform` | plain array; `for…of` loop with a local state variable |  |
| `partition` | const | `platform` | plain array; two `filter` calls, or `Object.groupBy(a, (x) => (pred(x) ? 'pass' : 'fail'))` |  |
| `separate` | const | `platform` | plain array; `getFailures` + `getSuccesses` idioms above |  |
| `size` | const | `platform` | plain array; `a.length` |  |
| `sort` | const | `platform` | plain array; `a.toSorted(compare)` |  |
| `sortWith` | const | `platform` | plain array; `a.toSorted((x, y) => compare(f(x), f(y)))` |  |
| `splitAt` | const | `platform` | plain array; `[a.slice(0, n), a.slice(n)]` |  |
| `splitNonEmptyAt` | const | `platform` | plain array; `[a.slice(0, n), a.slice(n)]` |  |
| `split` | const | `out-of-scope` | plain array; local helper or a collection-utility library (split into n parts) | No built-in |
| `splitWhere` | const | `platform` | plain array; `findIndex` + two `slice` calls |  |
| `tail` | const | `platform` | plain array; `a.slice(1)` |  |
| `tailNonEmpty` | const | `platform` | plain array; `a.slice(1)` |  |
| `takeRight` | const | `platform` | plain array; `n > 0 ? a.slice(-n) : []` | `slice(-0)` returns the whole array, hence the guard |
| `takeWhile` | const | `platform` | plain array; `a.slice(0, i)` where `i = a.findIndex((x) => !pred(x))` (−1 means all) |  |
| `union` | const | `platform` | plain array; `[...new Set(a).union(new Set(b))]` | ES2025 Set methods |
| `dedupe` | const | `platform` | plain array; `[...new Set(a)]` | Reference/primitive equality, not structural |
| `dedupeAdjacent` | const | `platform` | plain array; `a.filter((x, i) => i === 0 \|\| a[i - 1] !== x)` |  |
| `unzip` | const | `platform` | plain array; `[pairs.map((p) => p[0]), pairs.map((p) => p[1])]` |  |
| `zipWith` | const | `platform` | plain array; `a.slice(0, b.length).map((x, i) => f(x, b[i]))` |  |
| `zip` | const | `platform` | plain array; `a.slice(0, b.length).map((x, i) => [x, b[i]] as const)` |  |
| `remove` | const | `platform` | plain array; `a.toSpliced(i, 1)` |  |
| `modify` | const | `platform` | plain array; `a.with(i, f(a[i]))` |  |
| `replace` | const | `platform` | plain array; `a.with(i, x)` | Throws `RangeError` when out of range |
| `makeBy` | const | `platform` | plain array; `Array.from({ length: n }, (_, i) => f(i))` |  |
| `range` | const | `platform` | plain array; `Array.from({ length: end - start + 1 }, (_, i) => start + i)` |  |
| `contains` | const | `platform` | plain array; `a.includes(x)` | SameValueZero, not structural equality |
| `containsWith` | const | `platform` | plain array; `a.some((y) => eq(x, y))` |  |
| `findFirst` | const | `platform` | plain array; `a.find(pred)` |  |
| `findFirstIndex` | const | `platform` | plain array; `a.findIndex(pred)` | Returns −1 instead of an Option |
| `findLast` | const | `platform` | plain array; `a.findLast(pred)` |  |
| `findLastIndex` | const | `platform` | plain array; `a.findLastIndex(pred)` | Returns −1 instead of an Option |
| `every` | const | `platform` | plain array; `a.every(pred)` |  |
| `some` | const | `platform` | plain array; `a.some(pred)` |  |
| `join` | const | `platform` | plain array; `a.join(sep)` |  |
| `reduce` | const | `platform` | plain array; `a.reduce(f, init)` |  |
| `reduceRight` | const | `platform` | plain array; `a.reduceRight(f, init)` |  |
| `differenceWith` | const | `platform` | plain array; `a.filter((x) => !b.some((y) => eq(x, y)))` |  |
| `difference` | const | `platform` | plain array; `[...new Set(a).difference(new Set(b))]` | ES2025 Set methods |

## You already have this
An array, re-implemented so the interpreter can go faster. No interpreter, no problem.

**Built into the language or runtime (`platform`, 72)**

- `Chunk.NonEmptyChunk` → TS tuple type `readonly [T, ...T[]]`
- `Chunk.makeEquivalence` → plain array; `a.length === b.length && a.every((x, i) => eq(x, b[i]))`
- `Chunk.isChunk` → `Array.isArray(x)`
- `Chunk.empty` → plain array; `[]`
- `Chunk.make` → plain array; array literal `[a, b, c]`
- `Chunk.of` → plain array; `[x]`
- `Chunk.fromIterable` → plain array; `Array.from(iterable)` or `[...iterable]`
- `Chunk.reverse` → plain array; `a.toReversed()`
- `Chunk.get` → plain array; `a.at(i)` / `a[i]` (typed `T | undefined` under `noUncheckedIndexedAccess`)
- `Chunk.getUnsafe` → plain array; `a[i]!`
- `Chunk.append` → plain array; `[...a, x]`
- `Chunk.prepend` → plain array; `[x, ...a]`
- `Chunk.take` → plain array; `a.slice(0, n)` (lazy: `a.values().take(n)`)
- `Chunk.drop` → plain array; `a.slice(n)` (lazy: `a.values().drop(n)`)
- `Chunk.dropRight` → plain array; `a.slice(0, Math.max(0, a.length - n))`
- `Chunk.dropWhile` → plain array; `a.slice(i)` where `i = a.findIndex((x) => !pred(x))` (−1 means empty)
- `Chunk.prependAll` → plain array; `[...b, ...a]`
- `Chunk.appendAll` → plain array; `a.concat(b)`
- `Chunk.filterMap` → plain array; `a.flatMap((x) => (keep(x) ? [f(x)] : []))`
- `Chunk.filter` → plain array; `a.filter(pred)`
- `Chunk.filterMapWhile` → plain array; `for…of` loop with `break`
- `Chunk.compact` → plain array; `a.filter((x) => x != null)`
- `Chunk.flatMap` → plain array; `a.flatMap(f)`
- `Chunk.forEach` → plain array; `for (const x of a) …` / `a.forEach(f)`
- `Chunk.flatten` → plain array; `a.flat()`
- `Chunk.intersection` → plain array; `[...new Set(a).intersection(new Set(b))]`
- `Chunk.isEmpty` → plain array; `a.length === 0`
- `Chunk.isNonEmpty` → plain array; `a.length > 0`
- `Chunk.head`, `Chunk.headNonEmpty` → plain array; `a[0]` / `a.at(0)`
- `Chunk.headUnsafe` → plain array; `a[0]!`
- `Chunk.last`, `Chunk.lastNonEmpty` → plain array; `a.at(-1)`
- `Chunk.lastUnsafe` → plain array; `a.at(-1)!`
- `Chunk.map` → plain array; `a.map(f)`
- `Chunk.mapAccum` → plain array; `for…of` loop with a local state variable
- `Chunk.partition` → plain array; two `filter` calls, or `Object.groupBy(a, (x) => (pred(x) ? 'pass' : 'fail'))`
- `Chunk.separate` → plain array; `getFailures` + `getSuccesses` idioms above
- `Chunk.size` → plain array; `a.length`
- `Chunk.sort` → plain array; `a.toSorted(compare)`
- `Chunk.sortWith` → plain array; `a.toSorted((x, y) => compare(f(x), f(y)))`
- `Chunk.splitAt`, `Chunk.splitNonEmptyAt` → plain array; `[a.slice(0, n), a.slice(n)]`
- `Chunk.splitWhere` → plain array; `findIndex` + two `slice` calls
- `Chunk.tail`, `Chunk.tailNonEmpty` → plain array; `a.slice(1)`
- `Chunk.takeRight` → plain array; `n > 0 ? a.slice(-n) : []`
- `Chunk.takeWhile` → plain array; `a.slice(0, i)` where `i = a.findIndex((x) => !pred(x))` (−1 means all)
- `Chunk.union` → plain array; `[...new Set(a).union(new Set(b))]`
- `Chunk.dedupe` → plain array; `[...new Set(a)]`
- `Chunk.dedupeAdjacent` → plain array; `a.filter((x, i) => i === 0 || a[i - 1] !== x)`
- `Chunk.unzip` → plain array; `[pairs.map((p) => p[0]), pairs.map((p) => p[1])]`
- `Chunk.zipWith` → plain array; `a.slice(0, b.length).map((x, i) => f(x, b[i]))`
- `Chunk.zip` → plain array; `a.slice(0, b.length).map((x, i) => [x, b[i]] as const)`
- `Chunk.remove` → plain array; `a.toSpliced(i, 1)`
- `Chunk.modify` → plain array; `a.with(i, f(a[i]))`
- `Chunk.replace` → plain array; `a.with(i, x)`
- `Chunk.makeBy` → plain array; `Array.from({ length: n }, (_, i) => f(i))`
- `Chunk.range` → plain array; `Array.from({ length: end - start + 1 }, (_, i) => start + i)`
- `Chunk.contains` → plain array; `a.includes(x)`
- `Chunk.containsWith` → plain array; `a.some((y) => eq(x, y))`
- `Chunk.findFirst` → plain array; `a.find(pred)`
- `Chunk.findFirstIndex` → plain array; `a.findIndex(pred)`
- `Chunk.findLast` → plain array; `a.findLast(pred)`
- `Chunk.findLastIndex` → plain array; `a.findLastIndex(pred)`
- `Chunk.every` → plain array; `a.every(pred)`
- `Chunk.some` → plain array; `a.some(pred)`
- `Chunk.join` → plain array; `a.join(sep)`
- `Chunk.reduce` → plain array; `a.reduce(f, init)`
- `Chunk.reduceRight` → plain array; `a.reduceRight(f, init)`
- `Chunk.differenceWith` → plain array; `a.filter((x) => !b.some((y) => eq(x, y)))`
- `Chunk.difference` → plain array; `[...new Set(a).difference(new Set(b))]`

**The concept is gone; this is what you write instead (`not-needed`, 7)**

- `Chunk.Chunk` → `readonly T[]`
- `Chunk.ChunkTypeLambda` → nothing to write: delete the import
- `Chunk.toArray`, `Chunk.toReadonlyArray`, `Chunk.fromArrayUnsafe`, `Chunk.fromNonEmptyArrayUnsafe` → nothing to write: it is already an array (`a` → `a`)
- `Chunk.Chunk` → `T[number]` for the element type

**Not ours to ship; use this (`out-of-scope`, 2)**

- `Chunk.chunksOf` → plain array; local helper or a collection-utility library (`chunk`)
- `Chunk.split` → plain array; local helper or a collection-utility library (split into n parts)

## Use these instead
It was an array all along.

- Nothing to install: `readonly T[]` and `Array.prototype`.
- [es-toolkit](https://www.npmjs.com/package/es-toolkit): Collection helpers for the few gaps (`chunk`, `zip`). Plain arrays in, plain arrays out; MIT.

## Notes and gaps
- Chunk exists for the upstream stream interpreter's performance. better-effect streams move single elements or explicit batches (arrays), so the data structure has no role.
- Rows whose name also exists in the Array module carry the same native-array answer as there (prefixed "plain array;"), including its disposition.
- Structural equality on chunks (`Equal`) is not carried over; see Equal.

---
<!-- file: api/packages/effect/Clock.md -->

# packages/effect/Clock → better-effect
Upstream purpose: The time service: current wall-clock time in milliseconds and nanoseconds, a monotonic reading, and sleeping, replaceable in tests.
Module disposition: core → ambient `now()` / `sleep()` on the op context, overridable per `run` and with `@better-effect/test` `fakeClock` (DL-08, CC-04, B-03)
Package fate: see package summary

## Exports (6)
| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Clock` | interface | `core` | the `clock` option of `run(op, deps, { clock })`: `{ now(): number; sleep(ms: number, signal: AbortSignal): Promise<void> }` | Exact shape to be fixed with the prototype; plain object, fakes are plain objects |
| `Clock` | const | `not-needed` | `run(op, deps, { clock: fakeClock() })` | No service key; the clock is ambient on the context (DL-08) |
| `clockWith` | const | `core` | destructure `now` / `sleep` from the body context |  |
| `currentTimeMillis` | const | `core` | `now()` | R3 mapping |
| `currentTimeNanos` | const | `platform` | `BigInt(now()) * 1_000_000n` | Millisecond resolution; true nanoseconds are not offered by portable runtimes |
| `monotonicTimeNanos` | const | `open` | Q-C08-05: does the ambient clock expose a monotonic reading that `fakeClock` controls, or do users call `performance.now()` directly? | See notes |

## You already have this
**Built into the language or runtime (`platform`, 1)**

- `Clock.currentTimeNanos` → `BigInt(now()) * 1_000_000n`

**The concept is gone; this is what you write instead (`not-needed`, 1)**

- `Clock.Clock` → `run(op, deps, { clock: fakeClock() })`

## Notes and gaps
- Time is ambient, not a declared dep: `op(async ({ now, sleep }) => …)`; tests pass `run(op, deps, { clock })`.
- Q-C08-05 (open): the ambient clock in G1/G3 has only wall-clock `now()` (ms) and `sleep()`. Durations measured with wall time break under clock adjustment, and `fakeClock` cannot control `performance.now()`. Should the context also carry a monotonic reading (for example `elapsed()` in ms) controlled by the same clock override? Affects `timed`-style measurement, `@better-effect/schedule` max-elapsed policies and `@better-effect/opentelemetry` span timing.

---
<!-- file: api/packages/effect/Codegen.md -->

# packages/effect/Codegen → better-effect
Upstream purpose: A small code-generation toolkit: source fragments that carry import and declaration bindings until render time, template helpers, literal/key/doc-comment formatters, and a module builder that allocates names and orders declarations. Used by upstream generators (schema and API client emitters).
Module disposition: tooling → not shipped as a library; `@better-effect/cli` uses a TypeScript AST/printer library internally, and application-level generators (OpenAPI, SQL, protobuf clients) remain ecosystem tools
Package fate: see package summary

## Exports (18)
| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Binding` | interface | `tooling` | a symbol/identifier node of the AST library (`ast.identifier('User')`); renames are the library's job | Not public API |
| `DeclarationBinding` | interface | `tooling` | a symbol/identifier node of the AST library (`ast.identifier('User')`); renames are the library's job | Not public API |
| `Fragment` | type | `tooling` | a template literal: `` `export const Fragment{name} = Fragment{JSON.stringify(value)}` `` | Not public API |
| `Render` | type | `tooling` | a template literal: `` `export const Render{name} = Render{JSON.stringify(value)}` `` | Not public API |
| `CodeHole` | type | `tooling` | a template literal: `` `export const CodeHole{name} = CodeHole{JSON.stringify(value)}` `` | Not public API |
| `Import` | interface | `tooling` | `file.addImport({ from: './user.ts', names: ['User'] })` |  |
| `importNamespace` | function | `tooling` | `` `import * as importNamespace{ns} from importNamespace{JSON.stringify(path)}` `` |  |
| `importNamed` | function | `tooling` | `` `import { importNamed{name} } from importNamed{JSON.stringify(path)}` `` |  |
| `importDefault` | function | `tooling` | `` `import importDefault{name} from importDefault{JSON.stringify(path)}` `` |  |
| `code` | const | `tooling` | a tagged or plain template literal |  |
| `join` | const | `platform` | `parts.join(separator)` |  |
| `deferred` | const | `platform` | a thunk: `() => render()` |  |
| `indent` | function | `platform` | `text.replaceAll('\n', '\n  ')`; better: run the project formatter over the output |  |
| `literal` | const | `platform` | `JSON.stringify(value)` | Non-finite numbers and bigint need explicit handling in the tool |
| `propertyKey` | function | `platform` | `/^[A-Za-z_propertyKey][\wpropertyKey]*propertyKey/.test(key) ? key : JSON.stringify(key)` |  |
| `docComment` | function | `platform` | `` `/** docComment{text.replaceAll('*/', '*\\/')} */` `` |  |
| `Scope` | interface | `tooling` | the source-file object of the AST library |  |
| `Module` | class | `tooling` | `const file = ast.createSourceFile('out.ts'); file.addStatements(…); file.print()` | Name allocation and import de-duplication come with the AST library |

## You already have this
A code generator in the runtime's standard library. For when the standard library was not yet large enough.

**Built into the language or runtime (`platform`, 6)**

- `Codegen.join` → `parts.join(separator)`
- `Codegen.deferred` → a thunk: `() => render()`
- `Codegen.indent` → `text.replaceAll('\n', '\n  ')`; better: run the project formatter over the output
- `Codegen.literal` → `JSON.stringify(value)`
- `Codegen.propertyKey` → `/^[A-Za-z_propertyKey][\wpropertyKey]*propertyKey/.test(key) ? key : JSON.stringify(key)`
- `Codegen.docComment` → `` `/** docComment{text.replaceAll('*/', '*\\/')} */` ``

**Tooling, not runtime (`tooling`, 12)**

- `Codegen.Binding`, `Codegen.DeclarationBinding` → a symbol/identifier node of the AST library (`ast.identifier('User')`); renames are the library's job
- `Codegen.Fragment` → a template literal: `` `export const Fragment{name} = Fragment{JSON.stringify(value)}` ``
- `Codegen.Render` → a template literal: `` `export const Render{name} = Render{JSON.stringify(value)}` ``
- `Codegen.CodeHole` → a template literal: `` `export const CodeHole{name} = CodeHole{JSON.stringify(value)}` ``
- `Codegen.Import` → `file.addImport({ from: './user.ts', names: ['User'] })`
- `Codegen.importNamespace` → `` `import * as importNamespace{ns} from importNamespace{JSON.stringify(path)}` ``
- `Codegen.importNamed` → `` `import { importNamed{name} } from importNamed{JSON.stringify(path)}` ``
- `Codegen.importDefault` → `` `import importDefault{name} from importDefault{JSON.stringify(path)}` ``
- `Codegen.code` → a tagged or plain template literal
- `Codegen.Scope` → the source-file object of the AST library
- `Codegen.Module` → `const file = ast.createSourceFile('out.ts'); file.addStatements(…); file.print()`

## Notes and gaps
- Code generation is not a runtime capability of a typed-async library (RC-3). The only generator-like tools in G2 are `@better-effect/cli` (Effect → be, `eject`) and the API manifest/`llms.txt` emitters (CC-12); both are internal tooling and work on ASTs, not on string templates.
- Snippets use `ast` as a stand-in for a TypeScript AST/printer library (or the TypeScript compiler API's `factory`); names must be checked against the chosen one.
- If a future the `airlocks/` recipes (DL-05) needs emitted clients, it should lean on the generator of the wrapped library rather than on a shared better-effect codegen module (DL-05).

---
<!-- file: api/packages/effect/Combiner.md -->

# packages/effect/Combiner → better-effect
Upstream purpose: A one-method type class ("how to combine two values of the same type") with constructors for min, max, first, last, constant and separator-inserting combiners; the base for Reducer instances across upstream modules.
Module disposition: not-needed → a plain binary function `(a: A, b: A) => A` passed to `reduce`
Package fate: see package summary

## Exports (9)
| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Combiner` | interface | `not-needed` | function type `(a: A, b: A) => A` | No type-class objects (RC-4) |
| `make` | function | `not-needed` | `const combine = (a: Totals, b: Totals): Totals => ({ count: a.count + b.count })` | R-B: concrete replacement added (thin target). |
| `flip` | function | `platform` | `(a, b) => f(b, a)` |  |
| `min` | function | `platform` | `(a, b) => (compare(a, b) <= 0 ? a : b)`; numbers: `Math.min` |  |
| `max` | function | `platform` | `(a, b) => (compare(a, b) >= 0 ? a : b)`; numbers: `Math.max` |  |
| `first` | function | `platform` | `(a) => a` |  |
| `last` | function | `platform` | `(_, b) => b` |  |
| `constant` | function | `platform` | `() => value` |  |
| `intercalate` | function | `platform` | `(a, b) => f(f(a, sep), b)`; for strings `parts.join(sep)` |  |

## You already have this
A named interface for "a function of two arguments". The function works fine unnamed.

**Built into the language or runtime (`platform`, 7)**

- `Combiner.flip` → `(a, b) => f(b, a)`
- `Combiner.min` → `(a, b) => (compare(a, b) <= 0 ? a : b)`; numbers: `Math.min`
- `Combiner.max` → `(a, b) => (compare(a, b) >= 0 ? a : b)`; numbers: `Math.max`
- `Combiner.first` → `(a) => a`
- `Combiner.last` → `(_, b) => b`
- `Combiner.constant` → `() => value`
- `Combiner.intercalate` → `(a, b) => f(f(a, sep), b)`; for strings `parts.join(sep)`

**The concept is gone; this is what you write instead (`not-needed`, 2)**

- `Combiner.Combiner` → function type `(a: A, b: A) => A`
- `Combiner.make` → `const combine = (a: Totals, b: Totals): Totals => ({ count: a.count + b.count })`

## Use these instead
Installing a package for "a function of two arguments" would be a bold move.

- Nothing to install: `(a, b) => …` and `Array.prototype.reduce`.
- [es-toolkit](https://www.npmjs.com/package/es-toolkit): `minBy` / `maxBy` / `sumBy` when the reducer has a name already. Plain functions; MIT.

## Notes and gaps
- Type-class objects are part of the vocabulary better-effect drops (RC-4, DL-04). No better-effect API takes a combiner object; where merging is configurable an ordinary function parameter is used.

---
<!-- file: api/packages/effect/Config.md -->

# packages/effect/Config → better-effect
Upstream purpose: Declarative, typed configuration: descriptions of values to read from a provider (strings, numbers, booleans, durations, URLs, secrets, arrays, records), combinators (map, fallback, default, optional, nesting, struct of configs) and a typed error when reading or parsing fails.
Module disposition: package → `@better-effect/config` `config(schema, source)` returning `Op<Config, ConfigError>`; value shapes come from the Standard Schema validator
Package fate: see package summary

## Exports (34)
| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `isConfig` | const | `not-needed` | nothing to write: a config is `config(schema, source)`, an ordinary `Op` | No config description object; a config is a schema plus a source |
| `ConfigError` | class | `package` | `ConfigError` from `@better-effect/config` (a `NamedError` error with path and issues) | G1 parity row |
| `Config` | interface | `package` | `config(schema, source)` → `Op<T, ConfigError>` | The op is the config |
| `map` | const | `standard` | `z.pipe(z.string(), z.transform(f))` in the schema |  |
| `flatMap` | const | `not-needed` | `const cfg = await use(loadConfig); const mode = cfg.debug ? 'verbose' : 'quiet'` | Dependent reads are plain code after `use(loadConfig)` |
| `mapEffect` | const | `core` | `const cfg = await use(loadConfig); return use(next(cfg))` | Sequencing in an op body |
| `orElse` | const | `platform` | merge sources by spread (`{ ...fileValues, ...process.env }`); or `orElse` from `@better-effect/core` on the op |  |
| `all` | function | `standard` | `z.object({ port: …, dbUrl: … })`: one schema for the whole configuration |  |
| `withDefault` | const | `standard` | `z.prefault(z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number()), 3000)` |  |
| `option` | const | `standard` | `z.optional(z.string())` (`string \| undefined`) | No Option |
| `Success` | type | `standard` | validator's inferred output type (`StandardSchemaV1.InferOutput<typeof schema>`) |  |
| `Wrap` | type | `not-needed` | `z.object({ db: z.object({ host: z.string() }) })`: the object schema is already the nested structure | No per-leaf config values to wrap |
| `unwrap` | const | `not-needed` | `z.object({ db: z.object({ host: z.string() }) })`: the object schema is already the nested structure | No per-leaf config values to wrap |
| `schema` | function | `package` | `config(schema, source)` | This is the only constructor |
| `fail` | function | `core` | `fail(new ConfigError({ … }))` in a custom loader op |  |
| `succeed` | function | `platform` | `const cfg = { port: 3000 }` |  |
| `String` | function | `standard` | `z.string()` | Snippets use `v` as a stand-in for the project's Standard Schema validator |
| `NonEmptyString` | function | `standard` | `z.string().check(z.minLength(1))` |  |
| `Number` | function | `standard` | `z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number())` | Env values are strings, so coerce |
| `Finite` | function | `standard` | `z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number())` |  |
| `Int` | function | `standard` | `z.pipe(z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number()), z.int())` |  |
| `Literal` | function | `standard` | `z.enum(['dev', 'prod'])` |  |
| `Literals` | function | `standard` | `z.enum(['dev', 'prod'])` |  |
| `Array` | function | `standard` | `z.pipe(z.string(), z.transform((s) => s.split(',')))` | Separator is the schema's decision |
| `Record` | function | `standard` | `z.record(z.string(), z.string())` |  |
| `Boolean` | function | `standard` | `z.pipe(z.enum(['true', 'false']), z.transform((s) => s === 'true'))` | Avoid `Boolean('false') === true` |
| `Duration` | function | `standard` | `z.pipe(z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number()), z.int()).check(z.gte(0))` named `timeoutMs` (milliseconds) | See Duration: Q-C08-06 on accepted duration inputs |
| `ByteSize` | function | `standard` | `z.pipe(z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number()), z.int()).check(z.gte(0))` named `maxBytes` | See ByteSize |
| `Port` | function | `standard` | `z.pipe(z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number()), z.int()).check(z.gte(1), z.lte(65535))` |  |
| `LogLevel` | function | `standard` | `z.enum(['debug', 'info', 'warn', 'error'])` | No own logger (CC-07) |
| `Redacted` | function | `standard` | `z.string().check(z.minLength(1))`; do not log it (wrapping decision deferred to the `Redacted` module batch) | See notes |
| `URL` | function | `standard` | `z.pipe(z.url(), z.transform((s) => new URL(s)))` |  |
| `Date` | function | `standard` | `z.pipe(z.pipe(z.unknown(), z.transform((x) => new Date(x as string | number))), z.date())` |  |
| `nested` | const | `platform` | `z.object({ db: z.object({ … }) })`; prefix handling in the source (see ConfigProvider) |  |

## You already have this
Twenty-odd config primitives that your validator also has, with different names.

**Built into the language or runtime (`platform`, 3)**

- `Config.orElse` → merge sources by spread (`{ ...fileValues, ...process.env }`); or `orElse` from `@better-effect/core` on the op
- `Config.succeed` → `const cfg = { port: 3000 }`
- `Config.nested` → `z.object({ db: z.object({ … }) })`; prefix handling in the source (see ConfigProvider)

**Covered by an open standard (`standard`, 22)**

- `Config.map` → `z.pipe(z.string(), z.transform(f))` in the schema
- `Config.all` → `z.object({ port: …, dbUrl: … })`: one schema for the whole configuration
- `Config.withDefault` → `z.prefault(z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number()), 3000)`
- `Config.option` → `z.optional(z.string())` (`string | undefined`)
- `Config.Success` → validator's inferred output type (`StandardSchemaV1.InferOutput<typeof schema>`)
- `Config.String` → `z.string()`
- `Config.NonEmptyString` → `z.string().check(z.minLength(1))`
- `Config.Number` → `z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number())`
- `Config.Finite` → `z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number())`
- `Config.Int` → `z.pipe(z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number()), z.int())`
- `Config.Literal`, `Config.Literals` → `z.enum(['dev', 'prod'])`
- `Config.Array` → `z.pipe(z.string(), z.transform((s) => s.split(',')))`
- `Config.Record` → `z.record(z.string(), z.string())`
- `Config.Boolean` → `z.pipe(z.enum(['true', 'false']), z.transform((s) => s === 'true'))`
- `Config.Duration` → `z.pipe(z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number()), z.int()).check(z.gte(0))` named `timeoutMs` (milliseconds)
- `Config.ByteSize` → `z.pipe(z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number()), z.int()).check(z.gte(0))` named `maxBytes`
- `Config.Port` → `z.pipe(z.pipe(z.pipe(z.unknown(), z.transform(Number)), z.number()), z.int()).check(z.gte(1), z.lte(65535))`
- `Config.LogLevel` → `z.enum(['debug', 'info', 'warn', 'error'])`
- `Config.Redacted` → `z.string().check(z.minLength(1))`; do not log it (wrapping decision deferred to the `Redacted` module batch)
- `Config.URL` → `z.pipe(z.url(), z.transform((s) => new URL(s)))`
- `Config.Date` → `z.pipe(z.pipe(z.unknown(), z.transform((x) => new Date(x as string | number))), z.date())`

**The concept is gone; this is what you write instead (`not-needed`, 4)**

- `Config.isConfig` → nothing to write: a config is `config(schema, source)`, an ordinary `Op`
- `Config.flatMap` → `const cfg = await use(loadConfig); const mode = cfg.debug ? 'verbose' : 'quiet'`
- `Config.Wrap`, `Config.unwrap` → `z.object({ db: z.object({ host: z.string() }) })`: the object schema is already the nested structure

## Notes and gaps
- One schema describes the whole configuration object; the validator supplies primitives, defaults, optionals, coercion from strings and transforms. `@better-effect/config` only joins a source to a schema and reports a typed `ConfigError`.
- Per-key config values composed with combinators (upstream style) are replaced by one object schema validated once at the composition root (`wire`), then passed as a dep. Reading config inside arbitrary ops is discouraged (CC-03: deps by name).
- Coercion matters: env values are strings. `@better-effect/config` should document that the schema must coerce (validator coercion/transform), and must not add its own parsing rules (DL-03).
- Secrets: upstream wraps secret values in `Redacted`. better-effect has no such wrapper in G2; whether `@better-effect/config` needs one is for the batch that contains the `Redacted` module.
- Sketch (example only): `const loadConfig = config(AppConfig, envSource(process.env)); const cfg = unwrap(await run(loadConfig, {}));`

---
<!-- file: api/packages/effect/ConfigProvider.md -->

# packages/effect/ConfigProvider → better-effect
Upstream purpose: The raw source side of configuration: a path-addressed tree of string values with providers for environment variables, in-memory objects, `.env` content/files and directory trees, plus combinators for fallback, key-case conversion and nesting.
Module disposition: package → the `source` argument of `@better-effect/config` `config(schema, source)`: a plain object (for example `process.env`) or a small source function
Package fate: see package summary

## Exports (21)
| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Node` | type | `not-needed` | object literal: `{ db: { host: 'localhost', ports: ['5432'] } }` | Path-addressed node tree is replaced by a plain object validated by the schema |
| `makeValue` | function | `not-needed` | object literal: `{ db: { host: 'localhost', ports: ['5432'] } }` | Path-addressed node tree is replaced by a plain object validated by the schema |
| `makeRecord` | function | `not-needed` | object literal: `{ db: { host: 'localhost', ports: ['5432'] } }` | Path-addressed node tree is replaced by a plain object validated by the schema |
| `makeArray` | function | `not-needed` | object literal: `{ db: { host: 'localhost', ports: ['5432'] } }` | Path-addressed node tree is replaced by a plain object validated by the schema |
| `SourceError` | class | `package` | `ConfigError` from `@better-effect/config` (source-read failures carry `cause`) | One error type for read and parse failures |
| `Path` | type | `not-needed` | object literal: `{ db: { host: 'localhost', ports: ['5432'] } }` | Path-addressed node tree is replaced by a plain object validated by the schema |
| `ConfigProvider` | interface | `package` | `@better-effect/config` source: `Record<string, unknown>` or `(signal) => Promise<Record<string, unknown>>` | Shape to confirm in `@better-effect/config` design |
| `ConfigProvider` | const | `not-needed` | `config(schema, source)`: pass the source as the second argument | No ambient provider service; the source is an argument (CC-03) |
| `make` | function | `package` | a function `(signal) => Promise<Record<string, unknown>>` passed as source |  |
| `orElse` | const | `platform` | object spread: `{ ...fallback, ...primary }` |  |
| `mapInput` | const | `platform` | `Object.fromEntries(Object.entries(src).map(([k, v]) => [f(k), v]))` |  |
| `constantCase` | const | `package` | env-source option of `@better-effect/config` (`envSource(env, { prefix, separator })`) that maps schema keys to `CONSTANT_CASE` names | See notes |
| `nested` | const | `package` | `prefix` option of the env source; for objects `src[name]` |  |
| `layer` | const | `not-needed` | `wire({ config: async () => unwrap(await run(config(schema, envSource(process.env)), {})) })` | No layers; config is loaded once in `wire` and passed as a dep |
| `layerAdd` | const | `not-needed` | `wire({ config: async () => unwrap(await run(config(schema, envSource(process.env)), {})) })` | No layers; config is loaded once in `wire` and passed as a dep |
| `fromUnknown` | function | `platform` | the object itself | Tests pass a literal |
| `fromEnvRecord` | function | `package` | `envSource(record)` in `@better-effect/config` |  |
| `fromEnv` | function | `package` | `envSource(process.env)` (Workers: the `env` bindings object) |  |
| `fromDotEnvContents` | function | `platform` | `parseEnv(text)` from `node:util` | Node, Bun and Deno Node-compat; not needed on edge |
| `fromDotEnv` | const | `platform` | `process.loadEnvFile(path)` or `parseEnv(await readFile(path, 'utf8'))` |  |
| `fromDir` | const | `new-in-be` | N-C08-04: `@better-effect/config` `dirSource(path)` | Secret-mount directories |

## You already have this
A provider tree for what is, on every runtime we target, an object of strings.

**Built into the language or runtime (`platform`, 5)**

- `ConfigProvider.orElse` → object spread: `{ ...fallback, ...primary }`
- `ConfigProvider.mapInput` → `Object.fromEntries(Object.entries(src).map(([k, v]) => [f(k), v]))`
- `ConfigProvider.fromUnknown` → the object itself
- `ConfigProvider.fromDotEnvContents` → `parseEnv(text)` from `node:util`
- `ConfigProvider.fromDotEnv` → `process.loadEnvFile(path)` or `parseEnv(await readFile(path, 'utf8'))`

**The concept is gone; this is what you write instead (`not-needed`, 8)**

- `ConfigProvider.Node`, `ConfigProvider.makeValue`, `ConfigProvider.makeRecord`, `ConfigProvider.makeArray`, `ConfigProvider.Path` → object literal: `{ db: { host: 'localhost', ports: ['5432'] } }`
- `ConfigProvider.ConfigProvider` → `config(schema, source)`: pass the source as the second argument
- `ConfigProvider.layer`, `ConfigProvider.layerAdd` → `wire({ config: async () => unwrap(await run(config(schema, envSource(process.env)), {})) })`

## Notes and gaps
- Assumed shape (G2 says only "from env or files"): a source is `Record<string, unknown>` or `(signal) => Promise<Record<string, unknown>>`. With that, fallback is object spread, nesting and key casing are key mapping, and tests pass a literal object. No provider service, no layer (CC-03).
- N-C08-04 (new-in-be): `@better-effect/config` `dirSource(path)`: read a directory tree where each file is one value (container secret mounts). Rationale: common in Kubernetes and Docker deployments, needs file I/O and a typed read error, and cannot be expressed as an object literal.
- Env-key mapping needs one decision inside `@better-effect/config`: how nested schema keys map to flat env names (`db.host` ↔ `DB_HOST`). Proposed as an option of the env source (`envSource(env, { prefix, separator })`) rather than as free-standing combinators.
- `.env` parsing is available on the platform in Node (`node:util` `parseEnv`, `process.loadEnvFile`); on edge runtimes env arrives as a bindings object, so no parser is needed there.

---
<!-- file: api/packages/effect/Console.md -->

# packages/effect/Console → better-effect
Upstream purpose: The console as a replaceable service: effectful wrappers for every `console` method plus scoped helpers for groups and timers.
Module disposition: platform → the global `console` (WHATWG Console Standard), or an injected logger port in `deps` when output must be captured
Package fate: see package summary

## Exports (21)
| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Console` | interface | `platform` | the `Console` interface of the platform; or an application-defined logger port type in `deps` |  |
| `Console` | const | `not-needed` | `type Deps = { log: Log }` and a fake `{ log: { emit: (e) => seen.push(e) } }` in tests | No service key; a logger port is a named dep (CC-03) |
| `consoleWith` | const | `core` | `deps.log` in the op body (declared dep) | Only when output must be replaceable |
| `assert` | const | `platform` | `console.assert(…)` | Called directly in the body |
| `clear` | const | `platform` | `console.clear(…)` | Called directly in the body |
| `count` | const | `platform` | `console.count(…)` | Called directly in the body |
| `countReset` | const | `platform` | `console.countReset(…)` | Called directly in the body |
| `debug` | const | `platform` | `console.debug(…)` | Called directly in the body |
| `dir` | const | `platform` | `console.dir(…)` | Called directly in the body |
| `dirxml` | const | `platform` | `console.dirxml(…)` | Called directly in the body |
| `error` | const | `platform` | `console.error(…)` | Called directly in the body |
| `group` | const | `platform` | `console.group(label)` … `console.groupEnd()` |  |
| `info` | const | `platform` | `console.info(…)` | Called directly in the body |
| `log` | const | `platform` | `console.log(…)` | Called directly in the body |
| `table` | const | `platform` | `console.table(…)` | Called directly in the body |
| `time` | const | `platform` | `console.time(label)` … `console.timeEnd(label)` |  |
| `timeLog` | const | `platform` | `console.timeLog(…)` | Called directly in the body |
| `trace` | const | `platform` | `console.trace(…)` | Called directly in the body |
| `warn` | const | `platform` | `console.warn(…)` | Called directly in the body |
| `withGroup` | const | `platform` | `console.group(label); try { … } finally { console.groupEnd() }` |  |
| `withTime` | const | `platform` | `console.time(label); try { … } finally { console.timeEnd(label) }` | For real measurements use spans (`@better-effect/opentelemetry` `traced`) |

## You already have this
`console.log`, but you have to ask a service for it first.

**Built into the language or runtime (`platform`, 19)**

- `Console.Console` → the `Console` interface of the platform; or an application-defined logger port type in `deps`
- `Console.assert` → `console.assert(…)`
- `Console.clear` → `console.clear(…)`
- `Console.count` → `console.count(…)`
- `Console.countReset` → `console.countReset(…)`
- `Console.debug` → `console.debug(…)`
- `Console.dir` → `console.dir(…)`
- `Console.dirxml` → `console.dirxml(…)`
- `Console.error` → `console.error(…)`
- `Console.group` → `console.group(label)` … `console.groupEnd()`
- `Console.info` → `console.info(…)`
- `Console.log` → `console.log(…)`
- `Console.table` → `console.table(…)`
- `Console.time` → `console.time(label)` … `console.timeEnd(label)`
- `Console.timeLog` → `console.timeLog(…)`
- `Console.trace` → `console.trace(…)`
- `Console.warn` → `console.warn(…)`
- `Console.withGroup` → `console.group(label); try { … } finally { console.groupEnd() }`
- `Console.withTime` → `console.time(label); try { … } finally { console.timeEnd(label) }`

**The concept is gone; this is what you write instead (`not-needed`, 1)**

- `Console.Console` → `type Deps = { log: Log }` and a fake `{ log: { emit: (e) => seen.push(e) } }` in tests

## Notes and gaps
- better-effect ships no logger and no console service (CC-07). Calling `console.log` inside an op body is ordinary code. Code that needs testable output declares a logger port in its `deps` and tests pass a fake (CC-03), as R3 does with `deps.log.emit`.

---
<!-- file: api/packages/effect/Context.md -->

# packages/effect/Context → better-effect
Upstream purpose: The dependency container: typed service keys (plain keys, class-style keys, keys with default values) and an immutable map from keys to implementations with add/get/merge/pick/omit operations.
Module disposition: not-needed → a plain deps object type declared per op (`{ db: Db; log: Log }`), built once by `@better-effect/wire` `wire()` and narrowed with `provide` from `@better-effect/core` (CC-03)
Package fate: see package summary

## Exports (33)
| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `ServiceTypeId` | type | `not-needed` | nothing to write: delete the import | Runtime brand of service keys |
| `ServiceTypeId` | const | `not-needed` | nothing to write: delete the import | Runtime brand of service keys |
| `Key` | interface | `not-needed` | a property name in the deps object type | No service keys (C-07, CC-03) |
| `Service` | interface | `not-needed` | a property name in the deps object type | No service keys (C-07, CC-03) |
| `ServiceClass` | interface | `not-needed` | a property name in the deps object type | No service keys (C-07, CC-03) |
| `ServiceClass` | namespace | `not-needed` | `Deps['db']` (indexed access on the deps type) | Type helpers for service keys; use indexed access `Deps['db']` |
| `Service` | const | `not-needed` | a TypeScript `interface` for the port + a field in the deps type | R3 mapping of `Context.Service` |
| `Reference` | interface | `not-needed` | optional dep with a default (`deps.x ?? fallback`); library-defined ambient values live on the context (`now`, `sleep`, `signal`) | See notes |
| `Service` | namespace | `not-needed` | `Deps['db']` (indexed access on the deps type) | Type helpers for service keys; use indexed access `Deps['db']` |
| `Context` | interface | `core` | the deps object `R` of `Op<A, E, R>`; `Deps<typeof op>` extracts it | Plain object type |
| `makeUnsafe` | const | `not-needed` | `{ ...deps, [name]: value }` and `deps[name]`; an object has no cache to share | Internal/unsafe access to the key map and its default cache |
| `hasSameCache` | const | `not-needed` | `{ ...deps, [name]: value }` and `deps[name]`; an object has no cache to share | Internal/unsafe access to the key map and its default cache |
| `isContext` | const | `not-needed` | `typeof deps === 'object'` | Nothing to detect; deps are plain objects |
| `isKey` | const | `not-needed` | `typeof deps === 'object'` | Nothing to detect; deps are plain objects |
| `isReference` | const | `not-needed` | `typeof deps === 'object'` | Nothing to detect; deps are plain objects |
| `empty` | const | `platform` | `{}` |  |
| `make` | const | `platform` | object literal `{ db }` |  |
| `add` | const | `platform` | spread `{ ...deps, cache }` |  |
| `addUnsafe` | const | `not-needed` | `{ ...deps, [name]: value }` and `deps[name]`; an object has no cache to share | Internal/unsafe access to the key map and its default cache |
| `addOrOmit` | const | `platform` | conditional spread `{ ...deps, ...(x ? { x } : {}) }` |  |
| `getOrElse` | const | `platform` | `deps.x ?? fallback()` |  |
| `getOrUndefined` | const | `platform` | `deps.x` on an optional field | No Option |
| `getOrUndefinedUnsafe` | const | `not-needed` | `{ ...deps, [name]: value }` and `deps[name]`; an object has no cache to share | Internal/unsafe access to the key map and its default cache |
| `getUnsafe` | const | `platform` | `deps.x` | Presence is guaranteed by the declared deps type |
| `get` | const | `platform` | `deps.x` | Presence is guaranteed by the declared deps type |
| `shareDefaultValue` | const | `not-needed` | `{ ...deps, [name]: value }` and `deps[name]`; an object has no cache to share | Internal/unsafe access to the key map and its default cache |
| `getReferenceUnsafe` | const | `not-needed` | `{ ...deps, [name]: value }` and `deps[name]`; an object has no cache to share | Internal/unsafe access to the key map and its default cache |
| `getOption` | const | `platform` | `deps.x` on an optional field | No Option |
| `merge` | const | `platform` | spread `{ ...a, ...b }` | Composition root: `wire({ … })` from `@better-effect/wire` |
| `mergeAll` | const | `platform` | spread `{ ...a, ...b }` | Composition root: `wire({ … })` from `@better-effect/wire` |
| `pick` | const | `platform` | destructuring `const { db, log } = deps` | `use` already passes only what the sub-op declares |
| `omit` | const | `platform` | rest destructuring `const { db, ...rest } = deps` |  |
| `Reference` | const | `not-needed` | optional dep with a default (`deps.x ?? fallback`); library-defined ambient values live on the context (`now`, `sleep`, `signal`) | See notes |

## You already have this
A typed map from tags to services. TypeScript calls that an object.

**Built into the language or runtime (`platform`, 13)**

- `Context.empty` → `{}`
- `Context.make` → object literal `{ db }`
- `Context.add` → spread `{ ...deps, cache }`
- `Context.addOrOmit` → conditional spread `{ ...deps, ...(x ? { x } : {}) }`
- `Context.getOrElse` → `deps.x ?? fallback()`
- `Context.getOrUndefined`, `Context.getOption` → `deps.x` on an optional field
- `Context.getUnsafe`, `Context.get` → `deps.x`
- `Context.merge`, `Context.mergeAll` → spread `{ ...a, ...b }`
- `Context.pick` → destructuring `const { db, log } = deps`
- `Context.omit` → rest destructuring `const { db, ...rest } = deps`

**The concept is gone; this is what you write instead (`not-needed`, 19)**

- `Context.ServiceTypeId` → nothing to write: delete the import
- `Context.Key`, `Context.Service`, `Context.ServiceClass` → a property name in the deps object type
- `Context.ServiceClass`, `Context.Service` → `Deps['db']` (indexed access on the deps type)
- `Context.Service` → a TypeScript `interface` for the port + a field in the deps type
- `Context.Reference` → optional dep with a default (`deps.x ?? fallback`); library-defined ambient values live on the context (`now`, `sleep`, `signal`)
- `Context.makeUnsafe`, `Context.hasSameCache`, `Context.addUnsafe`, `Context.getOrUndefinedUnsafe`, `Context.shareDefaultValue`, `Context.getReferenceUnsafe` → `{ ...deps, [name]: value }` and `deps[name]`; an object has no cache to share
- `Context.isContext`, `Context.isKey`, `Context.isReference` → `typeof deps === 'object'`

## Use these instead
Dependency injection, re-imagined as passing an object. Again.

- Nothing to install: an object type for deps, object spread, and `wire()` from `@better-effect/wire` as the single composition root.
- [type-fest](https://www.npmjs.com/package/type-fest): Type helpers (`SetRequired`, `Simplify`, `Merge`) for shaping deps types. Types only, zero runtime; MIT OR CC0-1.0.

## Notes and gaps
- Service tags and class-expression service patterns are excluded by constraint (C-07, CC-08 bans `Tag`). A port is a TypeScript interface; its address is its property name in `deps` (ST-09: by name only).
- Container operations become object operations: add/merge → spread, pick/omit → destructuring, get → property access. Type safety comes from the declared `deps` type and the subset check at `use` (DL-02).
- `Reference` (a key with a default value, used upstream for runtime settings such as the clock, log level or concurrency) has two replacements: ambient context values that better-effect defines itself (`signal`, `now`, `sleep`, overridable per `run`), and optional deps with a default in user code (`deps.pageSize ?? 50`). User-defined ambient values are not offered; if AsyncContext standardises this may be revisited (G3 BP-01).
- Sketch (example only): `type Deps = { db: Db; log: Log }; const app = wire({ db: () => connect(), log: () => consoleLog }, { onBuildFailure: 'keep' }); await run(provide(job, { log: fakeLog }), { db });`

---
<!-- file: api/packages/effect/Cron.md -->

# packages/effect/Cron → better-effect
Upstream purpose: Cron expressions as values: parsing and formatting, matching a date against a schedule, computing next/previous occurrences (time-zone and DST aware) and iterating over future occurrences.
Module disposition: out-of-scope → a cron-expression library for parsing and next-run computation; the platform scheduler (EventBridge Scheduler, Workers Cron Triggers, Kubernetes CronJob) for actually firing
Package fate: see package summary

## Exports (15)
| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `DstOverlapPolicy` | type | `out-of-scope` | DST handling option of the cron library (set `timezone` and read its docs for repeated hours) | Time-zone edge cases belong with the parser |
| `Cron` | interface | `open` | Q-C08-08: cron policy in `@better-effect/schedule`, or library + platform scheduler only? Today: `new Cron('0 3 * * *', { timezone: 'Europe/Prague' })` | See notes |
| `isCron` | const | `out-of-scope` | `x instanceof Cron` |  |
| `make` | const | `out-of-scope` | `new Cron('0 3 * * 1-5', { timezone })` (write the expression; no field-set constructor) |  |
| `CronParseError` | class | `out-of-scope` | `try { new Cron(text) } catch (cause) { return fail(new InvalidCron({ text, cause })) }` with your own `NamedError('InvalidCron')` | The library throws; map it to a typed failure at the boundary |
| `isCronParseError` | const | `out-of-scope` | `try { new Cron(text) } catch (cause) { return fail(new InvalidCron({ text, cause })) }` with your own `NamedError('InvalidCron')` | The library throws; map it to a typed failure at the boundary |
| `parse` | const | `out-of-scope` | `try { return ok(new Cron(text)) } catch (e) { return err(e) }` | `ok` / `err` from `@better-effect/core` |
| `parseUnsafe` | const | `out-of-scope` | `new Cron(text)` |  |
| `format` | const | `out-of-scope` | `cron.getPattern()`; or keep the source string you parsed |  |
| `match` | const | `out-of-scope` | `cron.match(date)` |  |
| `next` | const | `out-of-scope` | `cron.nextRun(new Date(now()))` | Pass the ambient `now()` so tests stay deterministic |
| `prev` | const | `out-of-scope` | `cron.previousRuns(1, new Date(now()))[0]` |  |
| `sequence` | const | `out-of-scope` | `cron.nextRuns(n, from)`; or `function* () { let d = from; while ((d = cron.nextRun(d))) yield d }` |  |
| `Equivalence` | const | `out-of-scope` | `a.getPattern() === b.getPattern()` (plus time zone) | No `Equivalence` type |
| `equals` | const | `out-of-scope` | `a.getPattern() === b.getPattern()` (plus time zone) | No `Equivalence` type |

## You already have this
Cron inside the effect system, for the three people whose scheduler is a long-lived Node process.

**Not ours to ship; use this (`out-of-scope`, 14)**

- `Cron.DstOverlapPolicy` → DST handling option of the cron library (set `timezone` and read its docs for repeated hours)
- `Cron.isCron` → `x instanceof Cron`
- `Cron.make` → `new Cron('0 3 * * 1-5', { timezone })` (write the expression; no field-set constructor)
- `Cron.CronParseError`, `Cron.isCronParseError` → `try { new Cron(text) } catch (cause) { return fail(new InvalidCron({ text, cause })) }` with your own `NamedError('InvalidCron')`
- `Cron.parse` → `try { return ok(new Cron(text)) } catch (e) { return err(e) }`
- `Cron.parseUnsafe` → `new Cron(text)`
- `Cron.format` → `cron.getPattern()`; or keep the source string you parsed
- `Cron.match` → `cron.match(date)`
- `Cron.next` → `cron.nextRun(new Date(now()))`
- `Cron.prev` → `cron.previousRuns(1, new Date(now()))[0]`
- `Cron.sequence` → `cron.nextRuns(n, from)`; or `function* () { let d = from; while ((d = cron.nextRun(d))) yield d }`
- `Cron.Equivalence`, `Cron.equals` → `a.getPattern() === b.getPattern()` (plus time zone)

## Use these instead
Cron parsing has been a solved problem since before most runtimes we target existed.

- Nothing to install: on serverless and edge targets the platform's own cron trigger fires the handler; no in-process cron at all.
- [croner](https://www.npmjs.com/package/croner): Cron parser and in-process scheduler with time zones. Zero dependencies, runs on Node, Deno, Bun and browsers; `nextRun()` feeds straight into `sleep`; MIT.
- [cron-parser](https://www.npmjs.com/package/cron-parser): Cron expression parser and occurrence iterator. Parser only, when something else does the firing; MIT.

## Notes and gaps
- Q-C08-08 (open): should `@better-effect/schedule` offer a cron-driven `repeat` policy (taking "next occurrence" from a cron library through a small function parameter, so no parser is bundled), or is cron entirely left to the platform scheduler and a cron library? better-effect's main targets (Lambda, Workers) get cron from the platform, which argues for leaving it out.
- If a long-lived process needs it today: `repeat(job, { delay: () => nextRun().getTime() - now() })` with the next run computed by the cron library keeps the ambient clock in charge (CC-04). The `delay` function form is assumed from G2's "`delay | policy`".
- Snippets use `Cron` from the first pick as a concrete example; another cron library works the same way.

---
<!-- file: api/packages/effect/Data.md -->

# packages/effect/Data → better-effect
Upstream purpose: Base classes and helpers for immutable data with structural equality: plain and tagged data classes, tagged unions with generated constructors and matchers, and base classes for (tagged) errors that can be yielded in generators.
Module disposition: core → `NamedError('X')<{…}>` for errors; everything else is plain TypeScript (classes, `readonly` object types, discriminated unions)
Package fate: see package summary

## Exports (7)
| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Class` | const | `platform` | `type User = { readonly id: string; readonly name: string }` and an object literal; or a plain `class` | No structural equality (see Equal) |
| `TaggedClass` | const | `platform` | `type Circle = { readonly kind: 'Circle'; readonly r: number }` | A discriminated-union member Data unions use a `kind` discriminant; failures are told apart by the platform `name` field (DL-58). NamedError for non-errors: Q-P01-01. |
| `TaggedEnum` | type | `platform` | `type Shape = { kind: 'Circle'; r: number } \| { kind: 'Square'; side: number }` | Plain discriminated union |
| `TaggedEnum` | namespace | `platform` | `Extract<Shape, { kind: 'Circle' }>` for one member, `Shape['kind']` for the tags |  |
| `taggedEnum` | const | `platform` | `const circle = (r: number): Shape => ({ kind: 'Circle', r })` and `switch (shape.kind) { … }` | Constructors and matchers are one line each |
| `Error` | const | `platform` | `class ConfigMissing extends Error { override name = 'ConfigMissing' }` for defects; use `NamedError` when it is an expected failure | Thrown errors are defects (CC-01) |
| `TaggedError` | const | `core` | `class NotFound extends NamedError('NotFound')<{ id: string }> {}` | G1 parity table, R3 section 3 |

## You already have this
Structural equality by base class. TypeScript's `readonly` and a discriminated union cover the rest of the brochure.

**Built into the language or runtime (`platform`, 6)**

- `Data.Class` → `type User = { readonly id: string; readonly name: string }` and an object literal; or a plain `class`
- `Data.TaggedClass` → `type Circle = { readonly kind: 'Circle'; readonly r: number }`
- `Data.TaggedEnum` → `type Shape = { kind: 'Circle'; r: number } | { kind: 'Square'; side: number }`
- `Data.TaggedEnum` → `Extract<Shape, { kind: 'Circle' }>` for one member, `Shape['kind']` for the tags
- `Data.taggedEnum` → `const circle = (r: number): Shape => ({ kind: 'Circle', r })` and `switch (shape.kind) { … }`
- `Data.Error` → `class ConfigMissing extends Error { override name = 'ConfigMissing' }` for defects; use `NamedError` when it is an expected failure

## Notes and gaps
- `Data.TaggedError` → `NamedError` is the first row of the G1 parity table and of R3's mapping (11 uses there).
- Structural equality (two instances with equal fields are `Equal`) is not carried over: no `Equal` protocol exists (see Equal). Identity or explicit key functions (`memo`'s `key`) are used instead.
- `NamedError` must stay erasable-syntax-only (C-09): fields come from a constructor object and are assigned in the body, no parameter properties.
- Exhaustive matching over a tagged union is `switch (x.name)` with a `never` check in `default`; for errors, `recover(op, { Tag: handler })` is exhaustive by type (and `@better-effect/lint` `exhaustive-recover`).

---
<!-- file: api/packages/effect/DateTime.md -->

# packages/effect/DateTime → better-effect
Upstream purpose: Immutable date-time values, either UTC instants or instants with a time zone, with construction and parsing, zone conversion, comparison, calendar-part access and arithmetic, start/end/nearest rounding, formatting, and a "current time zone" service with layers.
Module disposition: platform → `Temporal.Instant` / `Temporal.ZonedDateTime` / `Temporal.PlainDate` and `Intl.DateTimeFormat`; the current time comes from the ambient `now()` of `@better-effect/core`
Package fate: see package summary

## Exports (96)
| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `DateTime` | type | `platform` | `Temporal.Instant \| Temporal.ZonedDateTime` | |
| `Utc` | interface | `platform` | `Temporal.Instant` | |
| `Zoned` | interface | `platform` | `Temporal.ZonedDateTime` | |
| `DateTime` | namespace | `not-needed` | `Temporal.ZonedDateTimeLike`, `Temporal.DurationLike` and friends are the input types | Type helpers |
| `TimeZone` | type | `platform` | `string` (IANA id such as `'Europe/Prague'`, or an offset such as `'+02:00'`) | Temporal takes zone ids as strings |
| `TimeZone` | namespace | `not-needed` | nothing to write: a zone is a string |  |
| `Disambiguation` | type | `platform` | `{ disambiguation: 'compatible' \| 'earlier' \| 'later' \| 'reject' }` option of Temporal |  |
| `isDateTime` | const | `platform` | `x instanceof Temporal.Instant \|\| x instanceof Temporal.ZonedDateTime` | |
| `isTimeZone` | const | `platform` | `typeof tz === 'string'` |  |
| `isTimeZoneOffset` | const | `platform` | `/^[+-]\d{2}:\d{2}isTimeZoneOffset/.test(tz)` |  |
| `isTimeZoneNamed` | const | `platform` | `Intl.supportedValuesOf('timeZone').includes(tz)` |  |
| `isUtc` | const | `platform` | `x instanceof Temporal.Instant` | |
| `isZoned` | const | `platform` | `x instanceof Temporal.ZonedDateTime` | |
| `Equivalence` | const | `platform` | `a.equals(b)`; instants only: `Temporal.Instant.compare(a, b) === 0` | |
| `Order` | const | `platform` | `Temporal.Instant.compare` (pass to `toSorted`) | |
| `clamp` | const | `platform` | `Temporal.Instant.compare(t, min) < 0 ? min : Temporal.Instant.compare(t, max) > 0 ? max : t` | |
| `fromDateUnsafe` | const | `platform` | `date.toTemporalInstant()` |  |
| `makeUnsafe` | const | `platform` | `Temporal.Instant.from(iso)` / `Temporal.Instant.fromEpochMilliseconds(ms)` (throws `RangeError`; validate at the boundary) | Safe/unsafe pair collapses into boundary validation |
| `fromEpochSeconds` | const | `platform` | `Temporal.Instant.fromEpochMilliseconds(seconds * 1000)` |  |
| `makeZonedUnsafe` | const | `platform` | `Temporal.ZonedDateTime.from({ year, month, day, hour, timeZone: tz }, { disambiguation })` or `t.toZonedDateTimeISO(tz)` | |
| `makeZoned` | const | `platform` | `Temporal.ZonedDateTime.from({ year, month, day, hour, timeZone: tz }, { disambiguation })` or `t.toZonedDateTimeISO(tz)` | |
| `make` | const | `platform` | `Temporal.Instant.from(iso)` / `Temporal.Instant.fromEpochMilliseconds(ms)` (throws `RangeError`; validate at the boundary) | Safe/unsafe pair collapses into boundary validation |
| `makeZonedFromString` | const | `platform` | `Temporal.ZonedDateTime.from('2026-11-28T10:00+01:00[Europe/Prague]')` | |
| `now` | const | `core` | `Temporal.Instant.fromEpochMilliseconds(now())` with the ambient `now()` | CC-04 |
| `nowAsDate` | const | `core` | `new Date(now())` |  |
| `nowUnsafe` | const | `platform` | `Temporal.Now.instant()` outside ops; inside an op use the ambient `now()` | Bypasses `fakeClock`, hence "unsafe" |
| `toUtc` | const | `platform` | `z.toInstant()` |  |
| `setZone` | const | `platform` | `t.toZonedDateTimeISO(tz)` / `z.withTimeZone(tz)` (throws `RangeError` on an unknown zone) |  |
| `setZoneOffset` | const | `platform` | `t.toZonedDateTimeISO('+02:00')` |  |
| `zoneMakeNamedUnsafe` | const | `platform` | `Intl.supportedValuesOf('timeZone').includes(tz) ? tz : undefined`; as a typed failure: `if (!valid) return fail(new UnknownZone({ tz }))` | Three variants, one check |
| `zoneMakeOffset` | const | `platform` | offset string, e.g. `'+02:00'` |  |
| `zoneMakeNamed` | const | `platform` | `Intl.supportedValuesOf('timeZone').includes(tz) ? tz : undefined`; as a typed failure: `if (!valid) return fail(new UnknownZone({ tz }))` | Three variants, one check |
| `zoneMakeNamedEffect` | const | `platform` | `Intl.supportedValuesOf('timeZone').includes(tz) ? tz : undefined`; as a typed failure: `if (!valid) return fail(new UnknownZone({ tz }))` | Three variants, one check |
| `zoneMakeLocal` | const | `platform` | `Temporal.Now.timeZoneId()` or `Intl.DateTimeFormat().resolvedOptions().timeZone` | |
| `zoneFromString` | const | `platform` | the string itself after the `supportedValuesOf` check |  |
| `zoneToString` | const | `platform` | `z.timeZoneId` |  |
| `setZoneNamed` | const | `platform` | `t.toZonedDateTimeISO(tz)` / `z.withTimeZone(tz)` (throws `RangeError` on an unknown zone) |  |
| `setZoneNamedUnsafe` | const | `platform` | `t.toZonedDateTimeISO(tz)` / `z.withTimeZone(tz)` (throws `RangeError` on an unknown zone) |  |
| `distance` | const | `platform` | `a.until(b)` (a `Temporal.Duration`); in ms: `b.epochMilliseconds - a.epochMilliseconds` |  |
| `min` | const | `platform` | `Temporal.Instant.compare(a, b) <= 0 ? a : b` | |
| `max` | const | `platform` | `Temporal.Instant.compare(a, b) >= 0 ? a : b` | |
| `isGreaterThan` | const | `platform` | `Temporal.Instant.compare(a, b) > 0` (`>=`, `<`, `<=`); or compare `epochMilliseconds` |  |
| `isGreaterThanOrEqualTo` | const | `platform` | `Temporal.Instant.compare(a, b) > 0` (`>=`, `<`, `<=`); or compare `epochMilliseconds` |  |
| `isLessThan` | const | `platform` | `Temporal.Instant.compare(a, b) > 0` (`>=`, `<`, `<=`); or compare `epochMilliseconds` |  |
| `isLessThanOrEqualTo` | const | `platform` | `Temporal.Instant.compare(a, b) > 0` (`>=`, `<`, `<=`); or compare `epochMilliseconds` |  |
| `between` | const | `platform` | `Temporal.Instant.compare(min, t) <= 0 && Temporal.Instant.compare(t, max) <= 0` | |
| `isFuture` | const | `core` | `t.epochMilliseconds > now()` | Ambient clock |
| `isFutureUnsafe` | const | `platform` | `t.epochMilliseconds > Date.now()` / `<` | Outside ops only |
| `isPast` | const | `core` | `t.epochMilliseconds < now()` | Ambient clock |
| `isPastUnsafe` | const | `platform` | `t.epochMilliseconds > Date.now()` / `<` | Outside ops only |
| `toDateUtc` | const | `platform` | `new Date(t.epochMilliseconds)` |  |
| `toDate` | const | `platform` | `new Date(t.epochMilliseconds)` |  |
| `zonedOffset` | const | `platform` | `z.offsetNanoseconds / 1e6` (ms) |  |
| `zonedOffsetIso` | const | `platform` | `z.offset` (e.g. `'+01:00'`) |  |
| `toEpochMillis` | const | `platform` | `t.epochMilliseconds` |  |
| `toEpochSeconds` | const | `platform` | `Math.floor(t.epochMilliseconds / 1000)` |  |
| `removeTime` | const | `platform` | `z.toPlainDate()`; back to an instant at midnight: `z.startOfDay().toInstant()` |  |
| `toParts` | const | `platform` | `z.year`, `z.month`, `z.day`, `z.hour`, `z.dayOfWeek`, … (zoned fields) |  |
| `toPartsUtc` | const | `platform` | `t.toZonedDateTimeISO('UTC').hour` and friends |  |
| `getPartUtc` | const | `platform` | `t.toZonedDateTimeISO('UTC').hour` and friends |  |
| `getPart` | const | `platform` | `z.year`, `z.month`, `z.day`, `z.hour`, `z.dayOfWeek`, … (zoned fields) |  |
| `setParts` | const | `platform` | `z.with({ hour: 9, minute: 0 })` |  |
| `setPartsUtc` | const | `platform` | `t.toZonedDateTimeISO('UTC').with({ hour: 9 }).toInstant()` |  |
| `CurrentTimeZone` | class | `not-needed` | `type Deps = { timeZone: string }`: a field in deps or config | No service keys (CC-03) |
| `setZoneCurrent` | const | `core` | `t.toZonedDateTimeISO(deps.timeZone)` | Declared dep |
| `withCurrentZone` | const | `core` | `provide(op, { timeZone: 'Europe/Prague' })` |  |
| `withCurrentZoneLocal` | const | `core` | `provide(op, { timeZone: Temporal.Now.timeZoneId() })` | |
| `withCurrentZoneOffset` | const | `core` | `provide(op, { timeZone: 'Europe/Prague' })` |  |
| `withCurrentZoneNamed` | const | `core` | `provide(op, { timeZone: 'Europe/Prague' })` |  |
| `nowInCurrentZone` | const | `core` | `Temporal.Instant.fromEpochMilliseconds(now()).toZonedDateTimeISO(deps.timeZone)` |  |
| `mutate` | const | `platform` | `z.with({ … })` / `z.add({ … })`; Temporal values are immutable and need no `Date` round-trip | The mutable-`Date` escape hatch has no purpose with Temporal |
| `mutateUtc` | const | `platform` | `z.with({ … })` / `z.add({ … })`; Temporal values are immutable and need no `Date` round-trip | The mutable-`Date` escape hatch has no purpose with Temporal |
| `mapEpochMillis` | const | `platform` | `Temporal.Instant.fromEpochMilliseconds(f(t.epochMilliseconds))` |  |
| `withDate` | const | `platform` | `z.with({ … })` / `z.add({ … })`; Temporal values are immutable and need no `Date` round-trip | The mutable-`Date` escape hatch has no purpose with Temporal |
| `withDateUtc` | const | `platform` | `z.with({ … })` / `z.add({ … })`; Temporal values are immutable and need no `Date` round-trip | The mutable-`Date` escape hatch has no purpose with Temporal |
| `match` | const | `platform` | `x instanceof Temporal.Instant ? onUtc(x) : onZoned(x)` | |
| `addDuration` | const | `platform` | `z.add({ days: 1, hours: 2 })` / `t.add({ milliseconds: ms })` | Instants take only time units; calendar units need a zoned value |
| `subtractDuration` | const | `platform` | `z.subtract({ months: 1 })` |  |
| `add` | const | `platform` | `z.add({ days: 1, hours: 2 })` / `t.add({ milliseconds: ms })` | Instants take only time units; calendar units need a zoned value |
| `subtract` | const | `platform` | `z.subtract({ months: 1 })` |  |
| `startOf` | const | `platform` | `z.startOfDay()`; month: `z.with({ day: 1 }).startOfDay()`; hour: `z.round({ smallestUnit: 'hour', roundingMode: 'floor' })` |  |
| `endOf` | const | `platform` | start of the next unit minus one step: `z.startOfDay().add({ days: 1 }).subtract({ nanoseconds: 1 })` | Prefer half-open ranges (`< nextStart`) over "end of" values |
| `nearest` | const | `platform` | `z.round({ smallestUnit: 'hour', roundingMode: 'halfExpand' })` |  |
| `format` | const | `platform` | `new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone: tz }).format(new Date(t.epochMilliseconds))` or `z.toLocaleString(locale, options)` |  |
| `formatLocal` | const | `platform` | `t.toLocaleString(locale, options)` (system zone) |  |
| `formatUtc` | const | `platform` | `t.toLocaleString(locale, { ...options, timeZone: 'UTC' })` |  |
| `formatIntl` | const | `platform` | `new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone: tz }).format(new Date(t.epochMilliseconds))` or `z.toLocaleString(locale, options)` |  |
| `formatIso` | const | `platform` | `t.toString()` |  |
| `formatIsoDate` | const | `platform` | `z.toPlainDate().toString()` |  |
| `formatIsoDateUtc` | const | `platform` | `t.toZonedDateTimeISO('UTC').toPlainDate().toString()` |  |
| `formatIsoOffset` | const | `platform` | `z.toString({ timeZoneName: 'never' })` |  |
| `formatIsoZoned` | const | `platform` | `z.toString()` |  |
| `layerCurrentZone` | const | `not-needed` | `wire({ timeZone: () => config.timeZone })` | No layers; a value in the composition root |
| `layerCurrentZoneOffset` | const | `not-needed` | `wire({ timeZone: () => config.timeZone })` | No layers; a value in the composition root |
| `layerCurrentZoneNamed` | const | `not-needed` | `wire({ timeZone: () => config.timeZone })` | No layers; a value in the composition root |
| `layerCurrentZoneLocal` | const | `not-needed` | `wire({ timeZone: () => Intl.DateTimeFormat().resolvedOptions().timeZone })` |  |

## You already have this
A date-time library inside the effect system, written while the language was busy standardising a better one.

**Built into the language or runtime (`platform`, 79)**

- `DateTime.DateTime` → `Temporal.Instant | Temporal.ZonedDateTime`
- `DateTime.Utc` → `Temporal.Instant`
- `DateTime.Zoned` → `Temporal.ZonedDateTime`
- `DateTime.TimeZone` → `string` (IANA id such as `'Europe/Prague'`, or an offset such as `'+02:00'`)
- `DateTime.Disambiguation` → `{ disambiguation: 'compatible' | 'earlier' | 'later' | 'reject' }` option of Temporal
- `DateTime.isDateTime` → `x instanceof Temporal.Instant || x instanceof Temporal.ZonedDateTime`
- `DateTime.isTimeZone` → `typeof tz === 'string'`
- `DateTime.isTimeZoneOffset` → `/^[+-]\d{2}:\d{2}isTimeZoneOffset/.test(tz)`
- `DateTime.isTimeZoneNamed` → `Intl.supportedValuesOf('timeZone').includes(tz)`
- `DateTime.isUtc` → `x instanceof Temporal.Instant`
- `DateTime.isZoned` → `x instanceof Temporal.ZonedDateTime`
- `DateTime.Equivalence` → `a.equals(b)`; instants only: `Temporal.Instant.compare(a, b) === 0`
- `DateTime.Order` → `Temporal.Instant.compare` (pass to `toSorted`)
- `DateTime.clamp` → `Temporal.Instant.compare(t, min) < 0 ? min : Temporal.Instant.compare(t, max) > 0 ? max : t`
- `DateTime.fromDateUnsafe` → `date.toTemporalInstant()`
- `DateTime.makeUnsafe`, `DateTime.make` → `Temporal.Instant.from(iso)` / `Temporal.Instant.fromEpochMilliseconds(ms)` (throws `RangeError`; validate at the boundary)
- `DateTime.fromEpochSeconds` → `Temporal.Instant.fromEpochMilliseconds(seconds * 1000)`
- `DateTime.makeZonedUnsafe`, `DateTime.makeZoned` → `Temporal.ZonedDateTime.from({ year, month, day, hour, timeZone: tz }, { disambiguation })` or `t.toZonedDateTimeISO(tz)`
- `DateTime.makeZonedFromString` → `Temporal.ZonedDateTime.from('2026-11-28T10:00+01:00[Europe/Prague]')`
- `DateTime.nowUnsafe` → `Temporal.Now.instant()` outside ops; inside an op use the ambient `now()`
- `DateTime.toUtc` → `z.toInstant()`
- `DateTime.setZone`, `DateTime.setZoneNamed`, `DateTime.setZoneNamedUnsafe` → `t.toZonedDateTimeISO(tz)` / `z.withTimeZone(tz)` (throws `RangeError` on an unknown zone)
- `DateTime.setZoneOffset` → `t.toZonedDateTimeISO('+02:00')`
- `DateTime.zoneMakeNamedUnsafe`, `DateTime.zoneMakeNamed`, `DateTime.zoneMakeNamedEffect` → `Intl.supportedValuesOf('timeZone').includes(tz) ? tz : undefined`; as a typed failure: `if (!valid) return fail(new UnknownZone({ tz }))`
- `DateTime.zoneMakeOffset` → offset string, e.g. `'+02:00'`
- `DateTime.zoneMakeLocal` → `Temporal.Now.timeZoneId()` or `Intl.DateTimeFormat().resolvedOptions().timeZone`
- `DateTime.zoneFromString` → the string itself after the `supportedValuesOf` check
- `DateTime.zoneToString` → `z.timeZoneId`
- `DateTime.distance` → `a.until(b)` (a `Temporal.Duration`); in ms: `b.epochMilliseconds - a.epochMilliseconds`
- `DateTime.min` → `Temporal.Instant.compare(a, b) <= 0 ? a : b`
- `DateTime.max` → `Temporal.Instant.compare(a, b) >= 0 ? a : b`
- `DateTime.isGreaterThan`, `DateTime.isGreaterThanOrEqualTo`, `DateTime.isLessThan`, `DateTime.isLessThanOrEqualTo` → `Temporal.Instant.compare(a, b) > 0` (`>=`, `<`, `<=`); or compare `epochMilliseconds`
- `DateTime.between` → `Temporal.Instant.compare(min, t) <= 0 && Temporal.Instant.compare(t, max) <= 0`
- `DateTime.isFutureUnsafe`, `DateTime.isPastUnsafe` → `t.epochMilliseconds > Date.now()` / `<`
- `DateTime.toDateUtc`, `DateTime.toDate` → `new Date(t.epochMilliseconds)`
- `DateTime.zonedOffset` → `z.offsetNanoseconds / 1e6` (ms)
- `DateTime.zonedOffsetIso` → `z.offset` (e.g. `'+01:00'`)
- `DateTime.toEpochMillis` → `t.epochMilliseconds`
- `DateTime.toEpochSeconds` → `Math.floor(t.epochMilliseconds / 1000)`
- `DateTime.removeTime` → `z.toPlainDate()`; back to an instant at midnight: `z.startOfDay().toInstant()`
- `DateTime.toParts`, `DateTime.getPart` → `z.year`, `z.month`, `z.day`, `z.hour`, `z.dayOfWeek`, … (zoned fields)
- `DateTime.toPartsUtc`, `DateTime.getPartUtc` → `t.toZonedDateTimeISO('UTC').hour` and friends
- `DateTime.setParts` → `z.with({ hour: 9, minute: 0 })`
- `DateTime.setPartsUtc` → `t.toZonedDateTimeISO('UTC').with({ hour: 9 }).toInstant()`
- `DateTime.mutate`, `DateTime.mutateUtc`, `DateTime.withDate`, `DateTime.withDateUtc` → `z.with({ … })` / `z.add({ … })`; Temporal values are immutable and need no `Date` round-trip
- `DateTime.mapEpochMillis` → `Temporal.Instant.fromEpochMilliseconds(f(t.epochMilliseconds))`
- `DateTime.match` → `x instanceof Temporal.Instant ? onUtc(x) : onZoned(x)`
- `DateTime.addDuration`, `DateTime.add` → `z.add({ days: 1, hours: 2 })` / `t.add({ milliseconds: ms })`
- `DateTime.subtractDuration`, `DateTime.subtract` → `z.subtract({ months: 1 })`
- `DateTime.startOf` → `z.startOfDay()`; month: `z.with({ day: 1 }).startOfDay()`; hour: `z.round({ smallestUnit: 'hour', roundingMode: 'floor' })`
- `DateTime.endOf` → start of the next unit minus one step: `z.startOfDay().add({ days: 1 }).subtract({ nanoseconds: 1 })`
- `DateTime.nearest` → `z.round({ smallestUnit: 'hour', roundingMode: 'halfExpand' })`
- `DateTime.format`, `DateTime.formatIntl` → `new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone: tz }).format(new Date(t.epochMilliseconds))` or `z.toLocaleString(locale, options)`
- `DateTime.formatLocal` → `t.toLocaleString(locale, options)` (system zone)
- `DateTime.formatUtc` → `t.toLocaleString(locale, { ...options, timeZone: 'UTC' })`
- `DateTime.formatIso` → `t.toString()`
- `DateTime.formatIsoDate` → `z.toPlainDate().toString()`
- `DateTime.formatIsoDateUtc` → `t.toZonedDateTimeISO('UTC').toPlainDate().toString()`
- `DateTime.formatIsoOffset` → `z.toString({ timeZoneName: 'never' })`
- `DateTime.formatIsoZoned` → `z.toString()`

**The concept is gone; this is what you write instead (`not-needed`, 7)**

- `DateTime.DateTime` → `Temporal.ZonedDateTimeLike`, `Temporal.DurationLike` and friends are the input types
- `DateTime.TimeZone` → nothing to write: a zone is a string
- `DateTime.CurrentTimeZone` → `type Deps = { timeZone: string }`: a field in deps or config
- `DateTime.layerCurrentZone`, `DateTime.layerCurrentZoneOffset`, `DateTime.layerCurrentZoneNamed` → `wire({ timeZone: () => config.timeZone })`
- `DateTime.layerCurrentZoneLocal` → `wire({ timeZone: () => Intl.DateTimeFormat().resolvedOptions().timeZone })`

## Use these instead
Temporal is the answer; the only question is whether your runtime has heard yet.

- Nothing to install: `Temporal` where the runtime ships it, `Intl.DateTimeFormat` everywhere.
- [temporal-polyfill](https://www.npmjs.com/package/temporal-polyfill): Small, spec-tracking Temporal polyfill. Lets code target the standard today and delete the dependency later; MIT.
- [date-fns](https://www.npmjs.com/package/date-fns): Function-per-task helpers over the legacy `Date`. For codebases that must stay on `Date`; tree-shakeable, plain functions; MIT.

## Notes and gaps
- Q-C08-07 (open): constraint C-02 names Node ≥ 24 and edge runtimes as targets, and not all of them ship `Temporal` yet. Do the docs (and `@better-effect/schedule` / `@better-effect/config` examples) use `Temporal` unconditionally with a polyfill note, or stay on epoch milliseconds + `Intl` and mention `Temporal` as the forward path? No `@better-effect/*` package may depend on `Temporal` at runtime either way (C-03 lists the allowed primitives; `Temporal` is not among them).
- better-effect's own time type is the epoch-millisecond `number` returned by the ambient `now()` (CC-04). Everything calendar- or zone-related is the application's choice of `Temporal` (or `Date`).
- The "current time zone" service and its four layers become a plain value: a `timeZone: string` field in deps or config (CC-03). The system zone is `Intl.DateTimeFormat().resolvedOptions().timeZone`.
- "Now" must come from the ambient clock to stay testable: `Temporal.Instant.fromEpochMilliseconds(now())`, never `Temporal.Now` inside an op (candidate rule for `@better-effect/lint`).
- In the snippets `t` is a `Temporal.Instant`, `z` a `Temporal.ZonedDateTime`, `tz` an IANA zone id string.

---
<!-- file: api/packages/effect/Deferred.md -->

# packages/effect/Deferred → better-effect
Upstream purpose: A one-shot, write-once cell that fibers can wait on: created empty, completed exactly once with a value, a failure, a defect or an interruption.
Module disposition: platform → `Promise.withResolvers()` (DL-34; `deferred` is not in `@better-effect/sync`)
Package fate: see package summary

## Exports (24)
| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Deferred` | interface | `platform` | `PromiseWithResolvers<Result<A, E>>`, from `Promise.withResolvers<Result<A, E>>()` | Platform built-in (ES2024), DL-34 |
| `isDeferred` | const | `not-needed` | nothing to write: the handle is created and owned by your code, so its type is known |  |
| `Deferred` | namespace | `not-needed` | nothing to write: delete the import (variance helpers) |  |
| `makeUnsafe` | const | `platform` | `const d = Promise.withResolvers<Result<A, E>>()` | Creation has no effect to wrap; a typed failure is a `Result` value you resolve with |
| `make` | const | `platform` | `const d = Promise.withResolvers<Result<A, E>>()` | Creation has no effect to wrap; a typed failure is a `Result` value you resolve with |
| `await` | re-export | `platform` | `const result = await d.promise` | Resolves to a `Result<A, E>`; check `result.kind`. Abortable waiting is the waiter's own signal handling |
| `complete` | const | `platform` | `d.resolve(await run(op, deps, { signal }))` | Run the op, hand its `Result` to the handle |
| `completeWith` | const | `platform` | `d.resolve(result)` with a `Result<A, E>` | `Exit` becomes `Result`; a second `resolve` is ignored by the platform |
| `done` | const | `platform` | `d.resolve(result)` with a `Result<A, E>` | `Exit` becomes `Result`; a second `resolve` is ignored by the platform |
| `fail` | const | `platform` | `d.resolve(err(error))` | A typed failure is a `Result` value |
| `failSync` | const | `platform` | `d.resolve(err(error))` | A typed failure is a `Result` value |
| `failCause` | const | `platform` | `d.reject(defect)`: waiters get a native rejection | A defect rejects the promise; `run` reports it as `defect` (DL-27) |
| `failCauseSync` | const | `platform` | `d.reject(defect)`: waiters get a native rejection | A defect rejects the promise; `run` reports it as `defect` (DL-27) |
| `die` | const | `platform` | `d.reject(defect)`: waiters get a native rejection | A defect rejects the promise; `run` reports it as `defect` (DL-27) |
| `dieSync` | const | `platform` | `d.reject(defect)`: waiters get a native rejection | A defect rejects the promise; `run` reports it as `defect` (DL-27) |
| `interrupt` | const | `platform` | abort the waiter's own signal: `controller.abort(reason)`; the handle itself is never cancelled | A promise is not cancelled; its waiters are |
| `interruptWith` | const | `platform` | abort the waiter's own signal: `controller.abort(reason)`; the handle itself is never cancelled | A promise is not cancelled; its waiters are |
| `isDone` | const | `platform` | a local flag set next to `d.resolve`: `let done = false` | A promise has no status accessor |
| `isDoneUnsafe` | const | `platform` | a local flag set next to `d.resolve`: `let done = false` | A promise has no status accessor |
| `poll` | function | `platform` | `done ? result : undefined` with a local flag and the settled `Result` | No Option |
| `succeed` | const | `platform` | `d.resolve(ok(value))` | A value is a `Result` value: `ok` from `@better-effect/core` |
| `sync` | const | `platform` | `d.resolve(ok(value))` | A value is a `Result` value: `ok` from `@better-effect/core` |
| `doneUnsafe` | const | `platform` | `d.resolve(result)` | Already synchronous |
| `into` | const | `platform` | `d.resolve(await run(op, deps, { signal }))` | Run the op, hand its `Result` to the handle |

## You already have this
A promise you resolve from outside. The platform calls it `Promise.withResolvers` and charges nothing.

**Built into the language or runtime** (`platform`, 22)

- `Deferred.Deferred` → `PromiseWithResolvers<Result<A, E>>`, from `Promise.withResolvers<Result<A, E>>()`
- `Deferred.makeUnsafe`, `Deferred.make` → `const d = Promise.withResolvers<Result<A, E>>()`
- `Deferred.await` → `const result = await d.promise`
- `Deferred.complete`, `Deferred.into` → `d.resolve(await run(op, deps, { signal }))`
- `Deferred.completeWith`, `Deferred.done` → `d.resolve(result)` with a `Result<A, E>`
- `Deferred.fail`, `Deferred.failSync` → `d.resolve(err(error))`
- `Deferred.failCause`, `Deferred.failCauseSync`, `Deferred.die`, `Deferred.dieSync` → `d.reject(defect)`: waiters get a native rejection
- `Deferred.interrupt`, `Deferred.interruptWith` → abort the waiter's own signal: `controller.abort(reason)`; the handle itself is never cancelled
- `Deferred.isDone`, `Deferred.isDoneUnsafe` → a local flag set next to `d.resolve`: `let done = false`
- `Deferred.poll` → `done ? result : undefined` with a local flag and the settled `Result`
- `Deferred.succeed`, `Deferred.sync` → `d.resolve(ok(value))`
- `Deferred.doneUnsafe` → `d.resolve(result)`

**The concept is gone; this is what you write instead** (`not-needed`, 2)

- `Deferred.isDeferred` → nothing to write: the handle is created and owned by your code, so its type is known
- `Deferred.Deferred` → nothing to write: delete the import (variance helpers)

## Notes and gaps
- `Promise.withResolvers()` (ES2024) is the write-once cell; `deferred` was dropped from `@better-effect/sync` (DL-34, native first). A typed failure travels as a `Result` you resolve with; a defect is `d.reject(defect)`.
- Handle shape: `const d = Promise.withResolvers<Result<A, E>>(); d.resolve(ok(value)); d.resolve(err(error)); d.resolve(result); d.reject(defect); await d.promise`. A promise settles once; a second `resolve` is ignored by the platform.
- A promise has no status accessor and no signal-aware wait: keep a local flag where you resolve, and give each waiter its own abort handling (`AbortSignal`).
- Upstream's eight ways to complete (succeed/sync/fail/failSync/failCause/failCauseSync/die/dieSync/interrupt/done/complete/completeWith/into) collapse into three: `ok(value)`, `err(error)`, a `Result` (DL-04: one way per concept). Defects and aborts are a rejection of the underlying promise.

---
<!-- file: api/packages/effect/Differ.md -->

# packages/effect/Differ → better-effect
Upstream purpose: An interface describing, for some type, how to compute a patch between two values, combine patches and apply a patch. Upstream uses it for forked fiber-local state.
Module disposition: not-needed → no fiber-local state to fork and merge (DL-01); application-level diffing uses a JSON diff/patch library
Package fate: see package summary

## Exports (1)
| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Differ` | interface | `not-needed` | `type Differ<T, P> = { diff(a: T, b: T): P; patch(p: P, a: T): T; combine(p1: P, p2: P): P }` as a local type if you need the shape; for JSON: `compare(a, b)` / `applyPatch(doc, ops)` from a JSON Patch library | Its only upstream job (merging forked fiber state) does not exist (DL-01) |

## You already have this
An interface with one export and no fibers left to use it on.

**The concept is gone; this is what you write instead (`not-needed`, 1)**

- `Differ.Differ` → `type Differ<T, P> = { diff(a: T, b: T): P; patch(p: P, a: T): T; combine(p1: P, p2: P): P }` as a local type if you need the shape; for JSON: `compare(a, b)` / `applyPatch(doc, ops)` from a JSON Patch library

## Use these instead
If you do need patches, the JSON world standardised them in 2013.

- Nothing to install: `structuredClone(value)` for snapshots; compare and reassign for everything small.
- [fast-json-patch](https://www.npmjs.com/package/fast-json-patch): RFC 6902 JSON Patch: `compare(a, b)`, `applyPatch(doc, ops)`. Standard patch format, plain data; MIT.
- [immer](https://www.npmjs.com/package/immer): Immutable updates that can emit patches (`produceWithPatches`). Patches as a by-product of ordinary mutation syntax; MIT.
- [jsondiffpatch](https://www.npmjs.com/package/jsondiffpatch): Structural diff with array move detection. When human-readable deltas matter; MIT.

## Notes and gaps
- None.

---
<!-- file: api/packages/effect/Duration.md -->

# packages/effect/Duration → better-effect
Upstream purpose: A value type for spans of time (finite, infinite or negative) with unit constructors, a permissive input type (numbers, strings like "5 seconds", objects), conversions, arithmetic, comparison, ISO-8601 parsing/formatting and human formatting.
Module disposition: platform → plain milliseconds (`number`) in every better-effect API; `Temporal.Duration` for ISO-8601 and calendar-aware durations; `Intl.DurationFormat` for display
Package fate: see package summary

## Exports (60)
| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Duration` | interface | `platform` | `number` (milliseconds); `Temporal.Duration` when calendar units or ISO strings are involved |  |
| `DurationValue` | type | `not-needed` | nothing to write: a number has no tagged representation; `Infinity` covers the infinite case |  |
| `Unit` | type | `platform` | `Temporal.DateTimeUnit` / the unit names of `Intl.DurationFormat` (`'seconds'`, `'minutes'`, …) | |
| `Input` | type | `open` | Q-C08-06: millisecond `number` only, or also `Temporal.Duration` / ISO strings? Today: `number` | See notes |
| `DurationObject` | interface | `platform` | `Temporal.DurationLike`: `{ hours: 1, minutes: 30 }` | |
| `fromInputUnsafe` | const | `platform` | `Temporal.Duration.from(input).total('milliseconds')` in `try/catch`; config strings: validate at the boundary | Parse once at the boundary |
| `fromInput` | const | `platform` | `Temporal.Duration.from(input).total('milliseconds')` in `try/catch`; config strings: validate at the boundary | Parse once at the boundary |
| `isDuration` | const | `platform` | `typeof x === 'number'` / `x instanceof Temporal.Duration` | |
| `isFinite` | const | `platform` | `Number.isFinite(ms)` |  |
| `isZero` | const | `platform` | `ms === 0` |  |
| `isNegative` | const | `platform` | `ms < 0` |  |
| `isPositive` | const | `platform` | `ms > 0` |  |
| `abs` | const | `platform` | `Math.abs(ms)` |  |
| `negate` | const | `platform` | `-ms` |  |
| `zero` | const | `platform` | `0` |  |
| `infinity` | const | `platform` | `Infinity` |  |
| `negativeInfinity` | const | `platform` | `-Infinity` |  |
| `nanos` | const | `platform` | `Number(ns) / 1e6` | Sub-millisecond precision is not used by any better-effect API |
| `micros` | const | `platform` | `Number(us) / 1e3` |  |
| `millis` | const | `platform` | `n` | The identity function, upstream edition |
| `seconds` | const | `platform` | `n * 1_000` |  |
| `minutes` | const | `platform` | `n * 60_000` |  |
| `hours` | const | `platform` | `n * 3_600_000` |  |
| `days` | const | `platform` | `n * 86_400_000` | Fixed 24-hour days; calendar days need `Temporal` |
| `weeks` | const | `platform` | `n * 604_800_000` |  |
| `toMicros` | const | `platform` | `BigInt(Math.round(ms * 1e3))` |  |
| `toMillis` | const | `platform` | `ms` |  |
| `toSeconds` | const | `platform` | `ms / 1_000` |  |
| `toMinutes` | const | `platform` | `ms / 60_000` |  |
| `toHours` | const | `platform` | `ms / 3_600_000` |  |
| `toDays` | const | `platform` | `ms / 86_400_000` |  |
| `toWeeks` | const | `platform` | `ms / 604_800_000` |  |
| `toNanosUnsafe` | const | `platform` | `BigInt(Math.round(ms * 1e6))` (guard `Number.isFinite(ms)` first) |  |
| `toNanos` | const | `platform` | `BigInt(Math.round(ms * 1e6))` (guard `Number.isFinite(ms)` first) |  |
| `toHrTime` | const | `platform` | `[Math.trunc(ms / 1000), Math.round((ms % 1000) * 1e6)]` | OpenTelemetry accepts this shape and plain ms numbers |
| `match` | const | `not-needed` | `Number.isFinite(ms) ? onFinite(ms) : onInfinite()` | One representation, nothing to match on |
| `matchPair` | const | `not-needed` | `Number.isFinite(ms) ? onFinite(ms) : onInfinite()` | One representation, nothing to match on |
| `Order` | const | `platform` | `(a, b) => a - b` |  |
| `between` | const | `platform` | `min <= ms && ms <= max` |  |
| `Equivalence` | const | `platform` | `a === b` |  |
| `min` | const | `platform` | `Math.min(a, b)` |  |
| `max` | const | `platform` | `Math.max(a, b)` |  |
| `clamp` | const | `platform` | `Math.min(Math.max(ms, min), max)` |  |
| `divide` | const | `platform` | `ms / k` (guard `k !== 0` where it matters) |  |
| `divideUnsafe` | const | `platform` | `ms / k` (guard `k !== 0` where it matters) |  |
| `times` | const | `platform` | `ms * k` |  |
| `subtract` | const | `platform` | `a - b` |  |
| `sum` | const | `platform` | `a + b` |  |
| `isLessThan` | const | `platform` | `a < b`, `a <= b`, `a > b`, `a >= b` |  |
| `isLessThanOrEqualTo` | const | `platform` | `a < b`, `a <= b`, `a > b`, `a >= b` |  |
| `isGreaterThan` | const | `platform` | `a < b`, `a <= b`, `a > b`, `a >= b` |  |
| `isGreaterThanOrEqualTo` | const | `platform` | `a < b`, `a <= b`, `a > b`, `a >= b` |  |
| `equals` | const | `platform` | `a === b` |  |
| `parts` | const | `platform` | `Temporal.Duration.from({ milliseconds: ms }).round({ largestUnit: 'days' })` then `.days`, `.hours`, … |  |
| `format` | const | `platform` | `new Intl.DurationFormat(locale, { style: 'short' }).format(Temporal.Duration.from({ milliseconds: ms }).round({ largestUnit: 'hours' }))` |  |
| `formatIso` | const | `platform` | `Temporal.Duration.from({ milliseconds: ms }).round({ largestUnit: 'hours' }).toString()` |  |
| `fromIso` | const | `platform` | `Temporal.Duration.from('PT1H30M').total('milliseconds')` | Throws `RangeError` on bad input; calendar units need `relativeTo` |
| `ReducerSum` | const | `not-needed` | `xs.reduce((a, b) => a + b, 0)`, `Math.max(...xs)`, `Math.min(...xs)` | No Reducer/Combiner type classes |
| `CombinerMax` | const | `not-needed` | `xs.reduce((a, b) => a + b, 0)`, `Math.max(...xs)`, `Math.min(...xs)` | No Reducer/Combiner type classes |
| `CombinerMin` | const | `not-needed` | `xs.reduce((a, b) => a + b, 0)`, `Math.max(...xs)`, `Math.min(...xs)` | No Reducer/Combiner type classes |

## You already have this
A wrapper type so that five seconds is no longer `5_000`. The number was doing fine.

**Built into the language or runtime (`platform`, 53)**

- `Duration.Duration` → `number` (milliseconds); `Temporal.Duration` when calendar units or ISO strings are involved
- `Duration.Unit` → `Temporal.DateTimeUnit` / the unit names of `Intl.DurationFormat` (`'seconds'`, `'minutes'`, …)
- `Duration.DurationObject` → `Temporal.DurationLike`: `{ hours: 1, minutes: 30 }`
- `Duration.fromInputUnsafe`, `Duration.fromInput` → `Temporal.Duration.from(input).total('milliseconds')` in `try/catch`; config strings: validate at the boundary
- `Duration.isDuration` → `typeof x === 'number'` / `x instanceof Temporal.Duration`
- `Duration.isFinite` → `Number.isFinite(ms)`
- `Duration.isZero` → `ms === 0`
- `Duration.isNegative` → `ms < 0`
- `Duration.isPositive` → `ms > 0`
- `Duration.abs` → `Math.abs(ms)`
- `Duration.negate` → `-ms`
- `Duration.zero` → `0`
- `Duration.infinity` → `Infinity`
- `Duration.negativeInfinity` → `-Infinity`
- `Duration.nanos` → `Number(ns) / 1e6`
- `Duration.micros` → `Number(us) / 1e3`
- `Duration.millis` → `n`
- `Duration.seconds` → `n * 1_000`
- `Duration.minutes` → `n * 60_000`
- `Duration.hours` → `n * 3_600_000`
- `Duration.days` → `n * 86_400_000`
- `Duration.weeks` → `n * 604_800_000`
- `Duration.toMicros` → `BigInt(Math.round(ms * 1e3))`
- `Duration.toMillis` → `ms`
- `Duration.toSeconds` → `ms / 1_000`
- `Duration.toMinutes` → `ms / 60_000`
- `Duration.toHours` → `ms / 3_600_000`
- `Duration.toDays` → `ms / 86_400_000`
- `Duration.toWeeks` → `ms / 604_800_000`
- `Duration.toNanosUnsafe`, `Duration.toNanos` → `BigInt(Math.round(ms * 1e6))` (guard `Number.isFinite(ms)` first)
- `Duration.toHrTime` → `[Math.trunc(ms / 1000), Math.round((ms % 1000) * 1e6)]`
- `Duration.Order` → `(a, b) => a - b`
- `Duration.between` → `min <= ms && ms <= max`
- `Duration.Equivalence`, `Duration.equals` → `a === b`
- `Duration.min` → `Math.min(a, b)`
- `Duration.max` → `Math.max(a, b)`
- `Duration.clamp` → `Math.min(Math.max(ms, min), max)`
- `Duration.divide`, `Duration.divideUnsafe` → `ms / k` (guard `k !== 0` where it matters)
- `Duration.times` → `ms * k`
- `Duration.subtract` → `a - b`
- `Duration.sum` → `a + b`
- `Duration.isLessThan`, `Duration.isLessThanOrEqualTo`, `Duration.isGreaterThan`, `Duration.isGreaterThanOrEqualTo` → `a < b`, `a <= b`, `a > b`, `a >= b`
- `Duration.parts` → `Temporal.Duration.from({ milliseconds: ms }).round({ largestUnit: 'days' })` then `.days`, `.hours`, …
- `Duration.format` → `new Intl.DurationFormat(locale, { style: 'short' }).format(Temporal.Duration.from({ milliseconds: ms }).round({ largestUnit: 'hours' }))`
- `Duration.formatIso` → `Temporal.Duration.from({ milliseconds: ms }).round({ largestUnit: 'hours' }).toString()`
- `Duration.fromIso` → `Temporal.Duration.from('PT1H30M').total('milliseconds')`

**The concept is gone; this is what you write instead (`not-needed`, 6)**

- `Duration.DurationValue` → nothing to write: a number has no tagged representation; `Infinity` covers the infinite case
- `Duration.match`, `Duration.matchPair` → `Number.isFinite(ms) ? onFinite(ms) : onInfinite()`
- `Duration.ReducerSum`, `Duration.CombinerMax`, `Duration.CombinerMin` → `xs.reduce((a, b) => a + b, 0)`, `Math.max(...xs)`, `Math.min(...xs)`

## Use these instead
Time spans: one multiplication for machines, one Intl call for humans.

- Nothing to install: `number` of milliseconds, `Temporal.Duration`, `Intl.DurationFormat`, `AbortSignal.timeout(ms)`.
- [ms](https://www.npmjs.com/package/ms): Parse and print short duration strings (`'5m'` ↔ `300000`). Handy for config values; one tiny function, no types to adopt; MIT.
- [temporal-polyfill](https://www.npmjs.com/package/temporal-polyfill): `Temporal.Duration` and `Intl.DurationFormat`-compatible formatting where the runtime lacks them. Standard API, removable later; MIT.

## Notes and gaps
- G1/G2/R3 already use plain milliseconds (`timeout(op, ms)`, `delay: 250`, `ttl: (r) => ms`). This table follows that.
- Q-C08-06 (open): do time options in `@better-effect/core`, `@better-effect/schedule` and `@better-effect/cache` accept only millisecond numbers, or also `Temporal.Duration` (and ISO strings like `'PT5S'`)? Numbers only keeps types shallow and the core tiny (QG-05, QG-08) but invites unit mistakes (`timeout(op, 30)`); accepting `Temporal.Duration` reads better but ties signatures to a not-yet-universal global (see Q-C08-07). A naming convention (`timeoutMs`) or a lint rule for suspiciously small values are cheaper middle grounds.
- Infinite durations: `Infinity` as a number works for `ttl` and comparisons; "no timeout" is expressed by not calling `timeout`.
- In the snippets `ms` is a number of milliseconds and `d` a `Temporal.Duration`.

---
<!-- file: api/packages/effect/Effect.md -->

# packages/effect/Effect → better-effect
Upstream purpose: The central module: the `Effect<A, E, R>` type and roughly 250 functions to create effects, sequence them (generators, do-notation, pipeable combinators), handle errors and causes, retry and repeat, time out and race, manage requirements and scopes, fork fibers, trace, log and meter, run transactions, and finally run an effect as a promise, callback or synchronously.
Module disposition: core → `@better-effect/core`: `Op`, `op`, `use`, `fail`, `recover`, `mapError`, `map`, `tap`, `orElse`, `provide`, `scope`/`spawn`, `all`, `race`, `timeout`, `settle`, `resource`, `airlock`, `run`, ambient `now`/`sleep`; resilience in `@better-effect/schedule`, caching in `@better-effect/cache`, telemetry through `@better-effect/opentelemetry` and the OpenTelemetry API
Package fate: kept as `@better-effect/core` plus the S2–S4 packages of G2; the `effect` package's data-structure and product modules are platform, ecosystem or recipes (see the other module files)

## Exports (250)
| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `TypeId` | type | `not-needed` | nothing to write: delete the import; an op is a function, `typeof x === 'function'` | No runtime brand |
| `TypeId` | const | `not-needed` | nothing to write: delete the import; an op is a function, `typeof x === 'function'` | No runtime brand |
| `Effect` | interface | `core` | `Op<A, E, R>` | G1 parity table, row 1 |
| `EffectUnify` | interface | `not-needed` | nothing to write: delete the import | Unification, HKT, variance and generator-iterator plumbing; declared specs need none of it (DL-02) |
| `EffectTypeLambda` | interface | `not-needed` | nothing to write: delete the import | Unification, HKT, variance and generator-iterator plumbing; declared specs need none of it (DL-02) |
| `Variance` | interface | `not-needed` | nothing to write: delete the import | Unification, HKT, variance and generator-iterator plumbing; declared specs need none of it (DL-02) |
| `Success` | type | `new-in-be` | N-C08-03: `ValueOf<typeof op>` in `@better-effect/core` | Symmetric with the existing `Deps<op>` |
| `Error` | type | `new-in-be` | N-C08-03: `ErrorOf<typeof op>` in `@better-effect/core` |  |
| `Services` | type | `core` | `Deps<typeof op>` | G2 5.2 deps block |
| `isEffect` | const | `not-needed` | `typeof x === 'function'`; no API accepts "value or op", so there is nothing to tell apart | One way per concept (DL-04) |
| `EffectIterator` | interface | `not-needed` | nothing to write: delete the import | Unification, HKT, variance and generator-iterator plumbing; declared specs need none of it (DL-02) |
| `All` | namespace | `not-needed` | nothing to write: `all` infers tuple and record result types itself | Type helper namespace |
| `all` | const | `core` | `await use(all([a, b], { concurrency: 1 }))` (migration keeps Effect's sequential default, DL-59); `await use(all([a, b]))` runs in parallel; `all({ user, orders }, { concurrency: 4 })` | G1 parity table |
| `partition` | const | `core` | `const rs = await use(allSettled(xs.map(f))); const ok = rs.flatMap((r) => (r.kind === 'ok' ? [r.value] : [])); const failed = rs.flatMap((r) => (r.kind === 'ok' ? [] : [r.error]))` | R-B: `allSettled` (core) accepted from the pages; was open on Q-C08-02 |
| `reduce` | const | `platform` | `let acc = init; for (const x of xs) acc = await use(step(acc, x))` |  |
| `validate` | const | `core` | `const rs = await use(allSettled(items.map(check), { concurrency: 1 })); const errors = rs.flatMap((r) => (r.kind === 'ok' ? [] : [r.error])); if (errors.length) return fail(new Invalid({ errors }))` | R-B: `allSettled` (core) was accepted from the pages (CONVENTIONS); it is the non-short-circuiting form Q-C08-02 asked for here |
| `findFirst` | const | `platform` | `for (const x of xs) if (await use(check(x))) return x` |  |
| `findFirstFilter` | const | `platform` | `for (const x of xs) if (await use(check(x))) return x` |  |
| `forEach` | const | `core` | `await use(all(xs.map(f), { concurrency: 1 }))` (migration writes `concurrency: 1` where Effect had no option, DL-59); parallel: `await use(all(xs.map(f)))`; same as `for (const x of xs) await use(f(x))` when sequential | R3 mapping |
| `head` | const | `platform` | `const [first] = await use(sub); if (first === undefined) return fail(new Empty())` |  |
| `whileLoop` | const | `platform` | `while (cond()) { await use(step) }` | The keyword still works |
| `promise` | const | `platform` | `await doThing(signal)` inside an op body | A rejection is a defect, exactly as upstream |
| `tryPromise` | const | `core` | `airlock({ classify: (cause) => new AwsCallFailed({ cause }), retryOnError: false })((signal) => client.send(cmd, { abortSignal: signal }))` (`retryOnError: false` keeps Effect's no-retry behaviour; new code gets the airlock default retry only for errors flagged `transient`, DL-54) | R3 mapping |
| `succeed` | const | `platform` | `return value` |  |
| `succeedNone` | const | `platform` | `return undefined` | No Option |
| `succeedSome` | const | `platform` | `return value` | No Option |
| `suspend` | const | `not-needed` | nothing to write: an op does not run until called | Already lazy |
| `sync` | const | `platform` | `const x = compute()` (a plain statement in the op body) | R-B: concrete replacement added (thin target). |
| `void` | re-export | `platform` | `return` |  |
| `undefined` | re-export | `platform` | `return` |  |
| `callback` | const | `platform` | `await new Promise<T>((resolve, reject) => { const req = start(resolve, reject); signal.addEventListener('abort', () => req.destroy(signal.reason), { once: true }) })` | R3 mapping for `http.request`; lift with `airlock` to type the failure |
| `never` | const | `platform` | `await new Promise<never>((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }))` | Settles only on abort |
| `Do` | const | `not-needed` | `const a = await use(x); const b = f(a);` | Do-notation is what `const` already does |
| `bindTo` | const | `not-needed` | `const a = await use(x); const b = f(a);` | Do-notation is what `const` already does |
| `let` | re-export | `not-needed` | `const a = await use(x); const b = f(a);` | Do-notation is what `const` already does |
| `bind` | const | `not-needed` | `const a = await use(x); const b = f(a);` | Do-notation is what `const` already does |
| `gen` | const | `core` | `op<{ errors: E; deps: R }>('loadUser')(async ({ use, fail, deps, signal, now }) => { … })` | `await use(sub)` replaces `yield*` |
| `gen` | namespace | `not-needed` | nothing to write: delete the import | Type helpers for generator bodies |
| `fail` | const | `core` | `return fail(new NotFound({ id }))` |  |
| `failSync` | const | `core` | `return fail(new NotFound({ id }))` |  |
| `failCause` | const | `not-needed` | `return fail(error)` for a failure, `throw defect` for a defect | No Cause (DL-27) |
| `failCauseSync` | const | `not-needed` | `return fail(error)` for a failure, `throw defect` for a defect | No Cause (DL-27) |
| `die` | const | `platform` | `throw new Error('unreachable', { cause })` | Defects are native throws |
| `try` | re-export | `platform` | `try { return JSON.parse(text) } catch (cause) { return fail(new BadJson({ cause })) }` |  |
| `yieldNow` | const | `platform` | `await scheduler.yield()` where available, else `await new Promise((r) => setTimeout(r, 0))` | No fiber scheduler to yield to; this yields to the event loop |
| `yieldNowWith` | const | `platform` | `await scheduler.postTask(() => {}, { priority: 'background' })` where available | Priorities belong to the platform scheduler |
| `withFiber` | const | `not-needed` | nothing to write: there is no current fiber; the per-run handles are `signal` and the body context | No fibers (DL-01) |
| `withFiberSucceed` | const | `not-needed` | nothing to write: there is no current fiber; the per-run handles are `signal` and the body context | No fibers (DL-01) |
| `fromResult` | const | `core` | `if (r.kind !== 'ok') return fail(r.error); const value = r.value` |  |
| `fromOption` | const | `platform` | `if (x == null) return fail(new Missing())` | No Option |
| `transposeOption` | const | `platform` | `const v = maybe === undefined ? undefined : await use(maybe)` |  |
| `fromNullishOr` | const | `platform` | `if (x == null) return fail(new Missing())` | No Option |
| `flatMap` | const | `core` | `const a = await use(first); const b = await use(next(a))` | `flatMap` is banned vocabulary (CC-08) |
| `flatten` | const | `core` | `await use(await use(outer))` |  |
| `andThen` | const | `core` | `const a = await use(first); const b = await use(next(a))` | `flatMap` is banned vocabulary (CC-08) |
| `tap` | const | `core` | `tap(sub, (a) => audit(a))`; in a body: `const a = await use(sub); await use(audit(a))` | G2 5.2 combinators |
| `result` | const | `open` | Q-C08-02: `const r = await attempt(sub)` (proposed), or only `settle(sub)`? | See notes |
| `option` | const | `core` | `await use(recover(sub, { NotFound: () => undefined }))` | No Option; handle the tags you mean |
| `exit` | const | `core` | `const outcome = await use(settle(sub))` → `kind: 'ok' \| 'failure' \| 'defect' \| 'aborted'` | B-04 |
| `map` | const | `core` | `map(sub, f)`; in a body: `f(await use(sub))` | G2 5.2 combinators |
| `as` | const | `platform` | `await use(sub); return value` |  |
| `asSome` | const | `platform` | `return await use(sub)` | No Option |
| `asVoid` | const | `platform` | `await use(sub); return` |  |
| `flip` | const | `not-needed` | `const o = await use(settle(sub)); if (o.kind === 'ok') return fail(new Unexpected({ value: o.value })); if (o.kind === 'failure') return o.error` | Rare; spelled out when needed |
| `zip` | const | `core` | `const [a, b] = await use(all([x, y], { concurrency: 1 }))` (migration writes `concurrency: 1`, DL-59; drop it to run both at once) |  |
| `zipWith` | const | `core` | `const [a, b] = await use(all([x, y], { concurrency: 1 })); return f(a, b)` (migration writes `concurrency: 1`, DL-59) |  |
| `catch` | re-export | `core` | `orElse(sub, (error) => fallback(error))` | G2 5.2 combinators |
| `catchTag` | const | `core` | `recover(sub, { NotFound: () => guest, Forbidden: () => redirect('/login') })` | Handled tags leave `E` (G1 parity table) |
| `catchTags` | const | `core` | `recover(sub, { NotFound: () => guest, Forbidden: () => redirect('/login') })` | Handled tags leave `E` (G1 parity table) |
| `catchReason` | const | `not-needed` | `recover(sub, { AiError: (e) => { switch (e.reason.name) { case 'RateLimit': return retryLater(); default: return fail(e) } } })` | Nested-reason helpers are a `switch` inside the handler |
| `catchReasons` | const | `not-needed` | `recover(sub, { AiError: (e) => { switch (e.reason.name) { case 'RateLimit': return retryLater(); default: return fail(e) } } })` | Nested-reason helpers are a `switch` inside the handler |
| `TagsWithReason` | type | `not-needed` | `Extract<E, { reason: { name: string } }>['name']` | Type helper for the row above |
| `unwrapReason` | const | `not-needed` | `recover(sub, { AiError: (e) => { switch (e.reason.name) { case 'RateLimit': return retryLater(); default: return fail(e) } } })` | Nested-reason helpers are a `switch` inside the handler |
| `catchCause` | const | `core` | `const o = await use(settle(sub)); if (o.kind !== 'ok' && o.kind !== 'aborted') await use(compensate)` | R3 compensation mapping (B-04) |
| `catchDefect` | const | `platform` | `try { await use(sub) } catch (defect) { … }` | The internal short-circuit sentinel must pass through such a `catch` untouched, or use `settle` (kind `'defect'`) |
| `catchIf` | const | `core` | `orElse(sub, (e) => (isTransient(e) ? fallback : fail(e)))` | Assumes the `orElse` handler may re-fail |
| `catchFilter` | const | `core` | `orElse(sub, (e) => (isTransient(e) ? fallback : fail(e)))` | Assumes the `orElse` handler may re-fail |
| `catchNoSuchElement` | const | `not-needed` | `const x = await use(sub); if (x === undefined) …` | Absence is `undefined`, not an error |
| `catchCauseIf` | const | `core` | `const o = await use(settle(sub)); if (o.kind !== 'ok' && o.kind !== 'aborted') await use(compensate)` | R3 compensation mapping (B-04) |
| `catchCauseFilter` | const | `core` | `const o = await use(settle(sub)); if (o.kind !== 'ok' && o.kind !== 'aborted') await use(compensate)` | R3 compensation mapping (B-04) |
| `mapError` | const | `core` | `mapError(sub, (e) => new Wrapped({ cause: e }))` | G2 5.2 combinators |
| `mapBoth` | const | `core` | `map(mapError(sub, onError), onValue)` |  |
| `orDie` | const | `core` | `orElse(sub, (e) => { throw new Error('unexpected', { cause: e }) })` | Turns a failure into a defect on purpose |
| `tapError` | const | `core` | `mapError(sub, (e) => { deps.log.warn(e.name); return e })` | Observe and pass through |
| `tapErrorTag` | const | `core` | `mapError(sub, (e) => { deps.log.warn(e.name); return e })` | Observe and pass through |
| `tapCause` | const | `core` | `const o = await use(settle(sub)); if (o.kind === 'defect') deps.log.error(o.defect)` then continue with `o` |  |
| `tapCauseIf` | const | `core` | `const o = await use(settle(sub)); if (o.kind === 'defect') deps.log.error(o.defect)` then continue with `o` |  |
| `tapCauseFilter` | const | `core` | `const o = await use(settle(sub)); if (o.kind === 'defect') deps.log.error(o.defect)` then continue with `o` |  |
| `tapDefect` | const | `core` | `const o = await use(settle(sub)); if (o.kind === 'defect') deps.log.error(o.defect)` then continue with `o` |  |
| `eventually` | const | `not-needed` | `retry(sub, { times: 5 })` from `@better-effect/schedule`: bounded on purpose | Unbounded retry violates CC-06 |
| `Retry` | namespace | `package` | `RetryOptions` type of `@better-effect/schedule` (`{ times, delay \| policy, retryIf, retryOnError }`) |  |
| `retry` | const | `package` | `retry(sub, { times: 3, policy: exponential({ base: 100 }), retryOnError: 'Transient' })` from `@better-effect/schedule` | Default policy PT-20; `retryIf(value)` for value-driven retry (B-01) |
| `retryOrElse` | const | `package` | `orElse(retry(sub, { times: 3 }), (e) => fallback(e))` |  |
| `sandbox` | const | `core` | `const outcome = await use(settle(sub))` | The outcome is the "sandboxed" view |
| `ignore` | const | `core` | `await use(orElse(sub, () => undefined))` |  |
| `ignoreCause` | const | `core` | `await use(settle(sub))` and drop the outcome | Swallowing defects should look deliberate |
| `withExecutionPlan` | const | `package` | `fallback(makeOp, steps)` from `@better-effect/schedule` (sibling proposal N-C09-01); without it: `orElse(retry(provide(sub, a), p), () => retry(provide(sub, b), p))` | See ExecutionPlan module |
| `withErrorReporting` | const | `standard` | `span.recordException(error); span.setStatus({ code: SpanStatusCode.ERROR })` (OpenTelemetry API); `traced` in `@better-effect/opentelemetry` does it for named ops | See ErrorReporter module (C09) |
| `orElseSucceed` | const | `core` | `orElse(sub, () => defaultValue)` |  |
| `firstSuccessOf` | const | `core` | `orElse(a, () => orElse(b, () => c))`; or a `for` loop over candidates keeping the last error |  |
| `timeout` | const | `core` | `timeout(sub, 5_000)` | Failure shape without `orElse`: Q-C08-01 |
| `timeoutOption` | const | `core` | `timeout(sub, 5_000, { orElse: () => undefined })` | No Option |
| `timeoutOrElse` | const | `core` | `timeout(sub, 5_000, { orElse: () => ({ status: 0, error: 'timeout' }) })` | R3 mapping |
| `delay` | const | `core` | `await sleep(250); return use(sub)` | Ambient `sleep` (CC-04) |
| `sleep` | const | `core` | `await sleep(250)` | Honours the op's signal and `fakeClock` |
| `timed` | const | `core` | `const t0 = now(); const a = await use(sub); const tookMs = now() - t0` | Monotonic variant: Q-C08-05 |
| `raceAll` | const | `core` | `await use(any([a, b, c]))` | Migration maps Effect's race (first success wins) to `any`; `race` is first to settle, like `Promise.race` (DL-59, DV-11). Losers are aborted through their signals |
| `raceAllFirst` | const | `core` | `const first = await use(race([a, b, c]))`: first to settle, like `Promise.race` (decided DL-59, closes Q-C08-03); Effect's `race` (first success) is `any` | See notes |
| `race` | const | `core` | `await use(any([a, b, c]))` | Migration maps Effect's race (first success wins) to `any`; `race` is first to settle, like `Promise.race` (DL-59, DV-11). Losers are aborted through their signals |
| `raceFirst` | const | `core` | `const first = await use(race([a, b, c]))`: first to settle, like `Promise.race` (decided DL-59, closes Q-C08-03); Effect's `race` (first success) is `any` | See notes |
| `filter` | const | `core` | `const keep = await use(all(xs.map(check), { concurrency: 8 })); return xs.filter((_, i) => keep[i])` |  |
| `filterMap` | const | `core` | `(await use(all(xs.map(f)))).filter((y) => y !== undefined)` |  |
| `filterMapEffect` | const | `core` | `(await use(all(xs.map(f)))).filter((y) => y !== undefined)` |  |
| `filterOrElse` | const | `platform` | `const a = await use(sub); return ok(a) ? a : use(other(a))` |  |
| `filterMapOrElse` | const | `platform` | `const a = await use(sub); return ok(a) ? a : use(other(a))` |  |
| `filterOrFail` | const | `platform` | `const a = await use(sub); if (!valid(a)) return fail(new Invalid({ a }))` | R3: "most combinators disappear" |
| `filterMapOrFail` | const | `platform` | `const a = await use(sub); if (!valid(a)) return fail(new Invalid({ a }))` | R3: "most combinators disappear" |
| `when` | const | `platform` | `if (cond) await use(sub)` |  |
| `match` | const | `core` | `map(orElse(sub, (e) => onFailure(e)), onSuccess)`; in a body: branch on the `Result` (Q-C08-02) |  |
| `matchEager` | const | `not-needed` | the non-eager row of the same name; e.g. `map(sub, f)` | "Eager" skips interpreter steps for already-resolved effects; there is no interpreter (DL-01) |
| `matchCause` | const | `core` | `const o = await use(settle(sub))`, then `switch (o.kind)` over the four kinds ending in `satisfies never` (full form on the concept page "Matching", DL-97) |  |
| `matchCauseEager` | const | `not-needed` | the non-eager row of the same name; e.g. `map(sub, f)` | "Eager" skips interpreter steps for already-resolved effects; there is no interpreter (DL-01) |
| `matchCauseEffectEager` | const | `not-needed` | the non-eager row of the same name; e.g. `map(sub, f)` | "Eager" skips interpreter steps for already-resolved effects; there is no interpreter (DL-01) |
| `matchCauseEffect` | const | `core` | `const o = await use(settle(sub))`, then `switch (o.kind)` over the four kinds ending in `satisfies never` (full form on the concept page "Matching", DL-97) |  |
| `matchEffect` | const | `core` | `map(orElse(sub, (e) => onFailure(e)), onSuccess)`; in a body: branch on the `Result` (Q-C08-02) |  |
| `isFailure` | const | `core` | `(await run(op, deps)).kind !== 'ok'` at the edge; in a body: Q-C08-02 |  |
| `isSuccess` | const | `core` | `(await run(op, deps)).kind === 'ok'` |  |
| `context` | const | `core` | `async ({ deps }) => deps.db.query(…)` | Deps are a declared object (CC-03) |
| `contextWith` | const | `core` | `async ({ deps }) => deps.db.query(…)` | Deps are a declared object (CC-03) |
| `provide` | const | `core` | `provide(sub, { db })` | Narrows `R` (G2 5.2) |
| `provideContext` | const | `core` | `provide(sub, { db })` | Narrows `R` (G2 5.2) |
| `setContext` | const | `core` | `await run(op, deps)`: passing all deps is running it |  |
| `service` | const | `core` | `async ({ deps }) => deps.db.query(…)` | Deps are a declared object (CC-03) |
| `serviceOption` | const | `core` | `deps.cache?.get(key)` with `cache?: Cache` in the declared deps | Optional dep, no Option |
| `updateContext` | const | `core` | `provide(sub, { log: withPrefix(deps.log, 'job') })` |  |
| `updateService` | const | `core` | `provide(sub, { log: withPrefix(deps.log, 'job') })` |  |
| `updateServiceScoped` | const | `core` | `await use(provide(inner, { log: child }))`: the override ends with the call | Nothing to restore; deps are immutable arguments |
| `provideService` | const | `core` | `provide(sub, { db })` | Narrows `R` (G2 5.2) |
| `provideServiceEffect` | const | `core` | `const db = await use(connect); return use(provide(sub, { db }))` | At the root this is `wire({ db: () => … })` |
| `scope` | const | `core` | `scope(async (group) => { … }, { onExit: 'abort' })`: `s` is the scope handle | No ambient current scope to fetch |
| `scoped` | const | `core` | `await use(scope(async (group) => { await using conn = await open(); … }, { onExit: 'abort' }))` | LIFO disposal on success, failure and abort (CC-05) |
| `scopedWith` | const | `core` | `await use(scope(async (group) => { await using conn = await open(); … }, { onExit: 'abort' }))` | LIFO disposal on success, failure and abort (CC-05) |
| `acquireRelease` | const | `core` | `await using conn = await use(resource(connect, (c) => c.close()))` | G1 parity table |
| `acquireDisposable` | const | `platform` | `await using handle = await open()` | The platform protocol, used directly |
| `acquireUseRelease` | const | `platform` | `await using dir = await tempDir(); return work(dir.path)` | R3 mapping |
| `addFinalizer` | const | `platform` | `await using stack = new AsyncDisposableStack(); stack.defer(() => cleanup())` |  |
| `ensuring` | const | `platform` | `try { return await use(sub) } finally { await cleanup() }` |  |
| `onError` | const | `core` | `const o = await use(settle(sub)); if (o.kind === 'failure' \|\| o.kind === 'defect') await cleanup(o)` |  |
| `onErrorIf` | const | `core` | `const o = await use(settle(sub)); if (o.kind === 'failure' \|\| o.kind === 'defect') await cleanup(o)` |  |
| `onErrorFilter` | const | `core` | `const o = await use(settle(sub)); if (o.kind === 'failure' \|\| o.kind === 'defect') await cleanup(o)` |  |
| `onExitPrimitive` | const | `core` | `const o = await use(settle(sub)); await report(o)` then continue with `o` | `onExitPrimitive` is the interpreter-level form of the same thing |
| `onExit` | const | `core` | `const o = await use(settle(sub)); await report(o)` then continue with `o` | `onExitPrimitive` is the interpreter-level form of the same thing |
| `onExitIf` | const | `core` | `const o = await use(settle(sub)); await report(o)` then continue with `o` | `onExitPrimitive` is the interpreter-level form of the same thing |
| `onExitFilter` | const | `core` | `const o = await use(settle(sub)); await report(o)` then continue with `o` | `onExitPrimitive` is the interpreter-level form of the same thing |
| `cached` | const | `package` | `memo(() => sub)` from `@better-effect/cache`; for deps built once per container: `lazy()` from `@better-effect/wire` |  |
| `cachedWithTTL` | const | `package` | `memo(() => sub, { ttl: () => 60_000, inFlight: 'share' })` | B-02 |
| `cachedInvalidateWithTTL` | const | `package` | `const cached = memo(() => sub, { ttl: () => 60_000 }); cached.invalidate()` | `invalidate` is proposal N-C08-01 (Cache module) |
| `interrupt` | const | `platform` | `controller.abort(reason)` from outside; inside a body `signal.throwIfAborted()` | CC-02 |
| `interruptible` | const | `not-needed` | nothing to write: an op that forwards `signal` is abortable by default | Cooperative cancellation (RISK-02) |
| `onInterrupt` | const | `platform` | `signal.addEventListener('abort', () => cleanup(signal.reason), { once: true })`; after the fact: `settle` kind `'aborted'` |  |
| `uninterruptible` | const | `new-in-be` | N-C08-02: `await use(shield(commit))` in `@better-effect/core` | Runs with a signal not linked to the caller's |
| `uninterruptibleMask` | const | `not-needed` | `await use(shield(critical)); await use(abortablePart)`: shield the part, not the whole | No masks; composition of shielded and normal calls |
| `interruptibleMask` | const | `not-needed` | `await use(shield(critical)); await use(abortablePart)`: shield the part, not the whole | No masks; composition of shielded and normal calls |
| `abortSignal` | const | `core` | `async ({ signal }) => fetch(url, { signal })` | Every body gets one (CC-02) |
| `Repeat` | namespace | `package` | `RepeatOptions` type of `@better-effect/schedule` |  |
| `forever` | const | `platform` | `while (!signal.aborted) { await use(sub) }` |  |
| `repeat` | const | `package` | `repeat(sub, { times: 10, delay: 1_000 })` from `@better-effect/schedule` | A policy's initial input is an ordinary argument |
| `repeatOrElse` | const | `package` | `orElse(repeat(sub, { times: 10 }), (e) => fallback(e))` |  |
| `replicate` | const | `platform` | `Array.from({ length: n }, () => sub)` |  |
| `replicateEffect` | const | `core` | `await use(all(Array.from({ length: n }, () => sub), { concurrency: 4 }))` |  |
| `schedule` | const | `package` | `repeat(sub, { times: 10, delay: 1_000 })` from `@better-effect/schedule` | A policy's initial input is an ordinary argument |
| `scheduleFrom` | const | `package` | `repeat(sub, { times: 10, delay: 1_000 })` from `@better-effect/schedule` | A policy's initial input is an ordinary argument |
| `tracer` | const | `standard` | `trace.getTracer('my-service')` (OpenTelemetry API); swap providers with `trace.setGlobalTracerProvider` in tests | CC-07 |
| `withTracer` | const | `standard` | `trace.getTracer('my-service')` (OpenTelemetry API); swap providers with `trace.setGlobalTracerProvider` in tests | CC-07 |
| `withTracerEnabled` | const | `standard` | a sampler in the OpenTelemetry SDK configuration | Sampling is SDK configuration, not per-call code |
| `withTracerTiming` | const | `not-needed` | nothing to write: OpenTelemetry spans always carry timing |  |
| `annotateSpans` | const | `standard` | `trace.getActiveSpan()?.setAttributes({ userId })` |  |
| `annotateCurrentSpan` | const | `standard` | `trace.getActiveSpan()?.setAttributes({ userId })` |  |
| `currentSpan` | const | `standard` | `trace.getActiveSpan()` |  |
| `currentParentSpan` | const | `standard` | `trace.getActiveSpan()` |  |
| `spanAnnotations` | const | `not-needed` | pass them when creating the span: `tracer.startActiveSpan(name, { attributes, links }, fn)` | No ambient annotation/link bags |
| `spanLinks` | const | `not-needed` | pass them when creating the span: `tracer.startActiveSpan(name, { attributes, links }, fn)` | No ambient annotation/link bags |
| `linkSpans` | const | `standard` | `tracer.startActiveSpan(name, { links: [{ context: other.spanContext() }] }, fn)` |  |
| `makeSpan` | const | `standard` | `tracer.startActiveSpan(name, async (span) => { try { … } finally { span.end() } })` |  |
| `makeSpanScoped` | const | `standard` | `tracer.startActiveSpan(name, async (span) => { try { … } finally { span.end() } })` |  |
| `useSpan` | const | `standard` | `tracer.startActiveSpan(name, async (span) => { try { … } finally { span.end() } })` |  |
| `withSpan` | const | `package` | `traced('charge', sub)` from `@better-effect/opentelemetry` | Records failure tag and status (RT-03) |
| `withSpanScoped` | const | `package` | `traced('charge', sub)` from `@better-effect/opentelemetry` | Records failure tag and status (RT-03) |
| `withParentSpan` | const | `standard` | `context.with(trace.setSpan(context.active(), parent), () => run(op, deps))` |  |
| `request` | const | `package` | `const loadUser = batch(async (ids: readonly string[]) => (await fetchUsers(ids)).map(ok)); await use(loadUser(id))` from `@better-effect/cache` | DataLoader semantics (G1 parity table) |
| `requestUnsafe` | const | `package` | `const loadUser = batch(async (ids: readonly string[]) => (await fetchUsers(ids)).map(ok)); await use(loadUser(id))` from `@better-effect/cache` | DataLoader semantics (G1 parity table) |
| `forkChild` | const | `core` | `scope(async (group) => { const task = group.spawn(sub); … }, { onExit: 'abort' })` | Children are joined or aborted by the scope (RT-02) |
| `forkIn` | const | `core` | pass the scope handle: `(s) => group.spawn(sub)` |  |
| `forkScoped` | const | `core` | `scope(async (group) => { const task = group.spawn(sub); … }, { onExit: 'abort' })` | Children are joined or aborted by the scope (RT-02) |
| `forkDetach` | const | `open` | Q-C08-04: sanctioned detached work (application-lifetime scope from `wire()`, `waitUntil` in recipes) or banned? | See notes |
| `awaitAllChildren` | const | `not-needed` | `scope(async (group) => { … }, { onExit: 'join' })`: waits for all children before it returns (opt-in; the default is abort, DL-28) | Opt-in `{ onExit: 'join' }`, not the default (DL-28) |
| `fiber` | const | `not-needed` | nothing to write: there is no current fiber; the per-run handles are `signal` and the body context | No fibers (DL-01) |
| `fiberId` | const | `not-needed` | nothing to write: there is no current fiber; the per-run handles are `signal` and the body context | No fibers (DL-01) |
| `RunOptions` | interface | `core` | `{ signal, clock }` third argument of `run` | G2 3.2 |
| `runFork` | const | `core` | `const controller = new AbortController(); const done = run(op, deps, { signal: controller.signal })` | The promise is the handle; detached lifetime: Q-C08-04 |
| `runForkWith` | const | `core` | `const controller = new AbortController(); const done = run(op, deps, { signal: controller.signal })` | The promise is the handle; detached lifetime: Q-C08-04 |
| `runCallbackWith` | const | `core` | `run(op, deps).then((result) => onDone(result))` |  |
| `runCallback` | const | `core` | `run(op, deps).then((result) => onDone(result))` |  |
| `runPromise` | const | `core` | `const r = await run(op, deps)` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |
| `runPromiseWith` | const | `core` | `const r = await run(op, deps)` | Never rejects: `r.kind` is `ok`, `failure`, `defect` or `aborted` (DL-27) |
| `runPromiseExit` | const | `core` | `const result = await run(op, deps, { signal })` | `Result<A, E>`; defects reject natively |
| `runPromiseExitWith` | const | `core` | `const result = await run(op, deps, { signal })` | `Result<A, E>`; defects reject natively |
| `runSync` | const | `not-needed` | `await run(op, deps)`; for a synchronous value call a plain function instead of an op | An op is async by definition (DL-01); see notes |
| `runSyncWith` | const | `not-needed` | `await run(op, deps)`; for a synchronous value call a plain function instead of an op | An op is async by definition (DL-01); see notes |
| `runSyncExit` | const | `not-needed` | `await run(op, deps)`; for a synchronous value call a plain function instead of an op | An op is async by definition (DL-01); see notes |
| `runSyncExitWith` | const | `not-needed` | `await run(op, deps)`; for a synchronous value call a plain function instead of an op | An op is async by definition (DL-01); see notes |
| `fn` | namespace | `not-needed` | `ReturnType<typeof loadUser>` | Type helpers |
| `fnUntraced` | const | `core` | `const loadUser = (id: string) => op<{ errors: NotFound; deps: { db: Db } }>('loadUser')(async ({ deps }) => { … })`; add `traced('loadUser', …)` for a span | A function returning an op; R3 mapping |
| `fn` | const | `core` | `const loadUser = (id: string) => op<{ errors: NotFound; deps: { db: Db } }>('loadUser')(async ({ deps }) => { … })`; add `traced('loadUser', …)` for a span | A function returning an op; R3 mapping |
| `clockWith` | const | `core` | `async ({ now, sleep }) => { … }` | Ambient clock (DL-08) |
| `logWithLevel` | const | `platform` | `deps.log.info('charged', { orderId })` on your logger port, or `console.info(…)` | No bespoke logger (CC-07); OTel Logs if you want them correlated |
| `log` | const | `platform` | `deps.log.info('charged', { orderId })` on your logger port, or `console.info(…)` | No bespoke logger (CC-07); OTel Logs if you want them correlated |
| `logFatal` | const | `platform` | `deps.log.info('charged', { orderId })` on your logger port, or `console.info(…)` | No bespoke logger (CC-07); OTel Logs if you want them correlated |
| `logWarning` | const | `platform` | `deps.log.info('charged', { orderId })` on your logger port, or `console.info(…)` | No bespoke logger (CC-07); OTel Logs if you want them correlated |
| `logError` | const | `platform` | `deps.log.info('charged', { orderId })` on your logger port, or `console.info(…)` | No bespoke logger (CC-07); OTel Logs if you want them correlated |
| `logInfo` | const | `platform` | `deps.log.info('charged', { orderId })` on your logger port, or `console.info(…)` | No bespoke logger (CC-07); OTel Logs if you want them correlated |
| `logDebug` | const | `platform` | `deps.log.info('charged', { orderId })` on your logger port, or `console.info(…)` | No bespoke logger (CC-07); OTel Logs if you want them correlated |
| `logTrace` | const | `platform` | `deps.log.info('charged', { orderId })` on your logger port, or `console.info(…)` | No bespoke logger (CC-07); OTel Logs if you want them correlated |
| `withLogger` | const | `core` | `provide(sub, { log: testLog })` | The logger is a dep like any other |
| `withSupervisor` | const | `not-needed` | nothing to write: no fibers to supervise; observe work with spans (`traced`) | DL-01 |
| `annotateLogs` | const | `platform` | `const log = deps.log.child({ requestId }); provide(sub, { log })` | Child-logger bindings of the logging library |
| `annotateLogsScoped` | const | `platform` | `const log = deps.log.child({ requestId }); provide(sub, { log })` | Child-logger bindings of the logging library |
| `withLogSpan` | const | `package` | `traced('step', sub)` from `@better-effect/opentelemetry` | Durations belong on spans |
| `track` | const | `standard` | `const o = await use(settle(sub)); counter.add(1, { outcome: o.kind })` with `metrics.getMeter('svc').createCounter('jobs')` | OpenTelemetry Metrics API |
| `trackSuccesses` | const | `standard` | `const o = await use(settle(sub)); counter.add(1, { outcome: o.kind })` with `metrics.getMeter('svc').createCounter('jobs')` | OpenTelemetry Metrics API |
| `trackErrors` | const | `standard` | `const o = await use(settle(sub)); counter.add(1, { outcome: o.kind })` with `metrics.getMeter('svc').createCounter('jobs')` | OpenTelemetry Metrics API |
| `trackDefects` | const | `standard` | `const o = await use(settle(sub)); counter.add(1, { outcome: o.kind })` with `metrics.getMeter('svc').createCounter('jobs')` | OpenTelemetry Metrics API |
| `trackDuration` | const | `standard` | `const t0 = now(); try { return await use(sub) } finally { histogram.record(now() - t0) }` | Or read durations from spans |
| `TransactionRetryReason` | type | `not-needed` | nothing to write: no transaction journal exists | No STM (see notes) |
| `TransactionMeta` | interface | `not-needed` | nothing to write: no transaction journal exists | No STM (see notes) |
| `TransactionMetaInner` | interface | `not-needed` | nothing to write: no transaction journal exists | No STM (see notes) |
| `Transaction` | class | `not-needed` | nothing to write: no transaction journal exists | No STM (see notes) |
| `tx` | const | `not-needed` | synchronous block: `balance.a -= n; balance.b += n` (atomic between `await`s); across awaits: `{ using _lock = await mutex.acquire({ signal }); await use(transfer) }` with `const mutex = semaphore(1)` from `@better-effect/sync` | Single-threaded event loop |
| `txRetry` | const | `not-needed` | `while (!ready()) await changed.promise` with `Promise.withResolvers()` or a `channel` from `@better-effect/sync` | Wait for a condition explicitly |
| `Effectify` | namespace | `not-needed` | `ReturnType<typeof promisify<…>>` | Type helpers |
| `effectify` | const | `platform` | `const readFileOp = (p: string) => airlock({ classify: (cause) => new FsError({ cause }) })(() => promisify(fs.readFile)(p))` | `node:util` `promisify` + `airlock` |
| `satisfiesSuccessType` | const | `platform` | `sub satisfies Op<User, NotFound, { db: Db }>` | The `satisfies` operator; specs are declared anyway (DL-02) |
| `satisfiesErrorType` | const | `platform` | `sub satisfies Op<User, NotFound, { db: Db }>` | The `satisfies` operator; specs are declared anyway (DL-02) |
| `satisfiesServicesType` | const | `platform` | `sub satisfies Op<User, NotFound, { db: Db }>` | The `satisfies` operator; specs are declared anyway (DL-02) |
| `mapEager` | const | `not-needed` | the non-eager row of the same name; e.g. `map(sub, f)` | "Eager" skips interpreter steps for already-resolved effects; there is no interpreter (DL-01) |
| `mapErrorEager` | const | `not-needed` | the non-eager row of the same name; e.g. `map(sub, f)` | "Eager" skips interpreter steps for already-resolved effects; there is no interpreter (DL-01) |
| `mapBothEager` | const | `not-needed` | the non-eager row of the same name; e.g. `map(sub, f)` | "Eager" skips interpreter steps for already-resolved effects; there is no interpreter (DL-01) |
| `flatMapEager` | const | `not-needed` | the non-eager row of the same name; e.g. `map(sub, f)` | "Eager" skips interpreter steps for already-resolved effects; there is no interpreter (DL-01) |
| `catchEager` | const | `not-needed` | the non-eager row of the same name; e.g. `map(sub, f)` | "Eager" skips interpreter steps for already-resolved effects; there is no interpreter (DL-01) |
| `fnUntracedEager` | const | `not-needed` | the non-eager row of the same name; e.g. `map(sub, f)` | "Eager" skips interpreter steps for already-resolved effects; there is no interpreter (DL-01) |

## You already have this
Two hundred and fifty exports, most of them ways to avoid writing `await`, `if` and `try`.

**Built into the language or runtime (`platform`, 52)**

- `Effect.reduce` → `let acc = init; for (const x of xs) acc = await use(step(acc, x))`
- `Effect.findFirst`, `Effect.findFirstFilter` → `for (const x of xs) if (await use(check(x))) return x`
- `Effect.head` → `const [first] = await use(sub); if (first === undefined) return fail(new Empty())`
- `Effect.whileLoop` → `while (cond()) { await use(step) }`
- `Effect.promise` → `await doThing(signal)` inside an op body
- `Effect.succeed`, `Effect.succeedSome` → `return value`
- `Effect.succeedNone` → `return undefined`
- `Effect.sync` → `const x = compute()` (a plain statement in the op body)
- `Effect.void`, `Effect.undefined` → `return`
- `Effect.callback` → `await new Promise<T>((resolve, reject) => { const req = start(resolve, reject); signal.addEventListener('abort', () => req.destroy(signal.reason), { once: true }) })`
- `Effect.never` → `await new Promise<never>((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }))`
- `Effect.die` → `throw new Error('unreachable', { cause })`
- `Effect.try` → `try { return JSON.parse(text) } catch (cause) { return fail(new BadJson({ cause })) }`
- `Effect.yieldNow` → `await scheduler.yield()` where available, else `await new Promise((r) => setTimeout(r, 0))`
- `Effect.yieldNowWith` → `await scheduler.postTask(() => {}, { priority: 'background' })` where available
- `Effect.fromOption`, `Effect.fromNullishOr` → `if (x == null) return fail(new Missing())`
- `Effect.transposeOption` → `const v = maybe === undefined ? undefined : await use(maybe)`
- `Effect.as` → `await use(sub); return value`
- `Effect.asSome` → `return await use(sub)`
- `Effect.asVoid` → `await use(sub); return`
- `Effect.catchDefect` → `try { await use(sub) } catch (defect) { … }`
- `Effect.filterOrElse`, `Effect.filterMapOrElse` → `const a = await use(sub); return ok(a) ? a : use(other(a))`
- `Effect.filterOrFail`, `Effect.filterMapOrFail` → `const a = await use(sub); if (!valid(a)) return fail(new Invalid({ a }))`
- `Effect.when` → `if (cond) await use(sub)`
- `Effect.acquireDisposable` → `await using handle = await open()`
- `Effect.acquireUseRelease` → `await using dir = await tempDir(); return work(dir.path)`
- `Effect.addFinalizer` → `await using stack = new AsyncDisposableStack(); stack.defer(() => cleanup())`
- `Effect.ensuring` → `try { return await use(sub) } finally { await cleanup() }`
- `Effect.interrupt` → `controller.abort(reason)` from outside; inside a body `signal.throwIfAborted()`
- `Effect.onInterrupt` → `signal.addEventListener('abort', () => cleanup(signal.reason), { once: true })`; after the fact: `settle` kind `'aborted'`
- `Effect.forever` → `while (!signal.aborted) { await use(sub) }`
- `Effect.replicate` → `Array.from({ length: n }, () => sub)`
- `Effect.logWithLevel`, `Effect.log`, `Effect.logFatal`, `Effect.logWarning`, `Effect.logError`, `Effect.logInfo`, `Effect.logDebug`, `Effect.logTrace` → `deps.log.info('charged', { orderId })` on your logger port, or `console.info(…)`
- `Effect.annotateLogs`, `Effect.annotateLogsScoped` → `const log = deps.log.child({ requestId }); provide(sub, { log })`
- `Effect.effectify` → `const readFileOp = (p: string) => airlock({ classify: (cause) => new FsError({ cause }) })(() => promisify(fs.readFile)(p))`
- `Effect.satisfiesSuccessType`, `Effect.satisfiesErrorType`, `Effect.satisfiesServicesType` → `sub satisfies Op<User, NotFound, { db: Db }>`

**Covered by an open standard (`standard`, 18)**

- `Effect.withErrorReporting` → `span.recordException(error); span.setStatus({ code: SpanStatusCode.ERROR })` (OpenTelemetry API); `traced` in `@better-effect/opentelemetry` does it for named ops
- `Effect.tracer`, `Effect.withTracer` → `trace.getTracer('my-service')` (OpenTelemetry API); swap providers with `trace.setGlobalTracerProvider` in tests
- `Effect.withTracerEnabled` → a sampler in the OpenTelemetry SDK configuration
- `Effect.annotateSpans`, `Effect.annotateCurrentSpan` → `trace.getActiveSpan()?.setAttributes({ userId })`
- `Effect.currentSpan`, `Effect.currentParentSpan` → `trace.getActiveSpan()`
- `Effect.linkSpans` → `tracer.startActiveSpan(name, { links: [{ context: other.spanContext() }] }, fn)`
- `Effect.makeSpan`, `Effect.makeSpanScoped`, `Effect.useSpan` → `tracer.startActiveSpan(name, async (span) => { try { … } finally { span.end() } })`
- `Effect.withParentSpan` → `context.with(trace.setSpan(context.active(), parent), () => run(op, deps))`
- `Effect.track`, `Effect.trackSuccesses`, `Effect.trackErrors`, `Effect.trackDefects` → `const o = await use(settle(sub)); counter.add(1, { outcome: o.kind })` with `metrics.getMeter('svc').createCounter('jobs')`
- `Effect.trackDuration` → `const t0 = now(); try { return await use(sub) } finally { histogram.record(now() - t0) }`

**The concept is gone; this is what you write instead (`not-needed`, 56)**

- `Effect.TypeId` → nothing to write: delete the import; an op is a function, `typeof x === 'function'`
- `Effect.EffectUnify`, `Effect.EffectTypeLambda`, `Effect.Variance`, `Effect.EffectIterator`, `Effect.gen` → nothing to write: delete the import
- `Effect.isEffect` → `typeof x === 'function'`; no API accepts "value or op", so there is nothing to tell apart
- `Effect.All` → nothing to write: `all` infers tuple and record result types itself
- `Effect.suspend` → nothing to write: an op does not run until called
- `Effect.Do`, `Effect.bindTo`, `Effect.let`, `Effect.bind` → `const a = await use(x); const b = f(a);`
- `Effect.failCause`, `Effect.failCauseSync` → `return fail(error)` for a failure, `throw defect` for a defect
- `Effect.withFiber`, `Effect.withFiberSucceed`, `Effect.fiber`, `Effect.fiberId` → nothing to write: there is no current fiber; the per-run handles are `signal` and the body context
- `Effect.flip` → `const o = await use(settle(sub)); if (o.kind === 'ok') return fail(new Unexpected({ value: o.value })); if (o.kind === 'failure') return o.error`
- `Effect.catchReason`, `Effect.catchReasons`, `Effect.unwrapReason` → `recover(sub, { AiError: (e) => { switch (e.reason.name) { case 'RateLimit': return retryLater(); default: return fail(e) } } })`
- `Effect.TagsWithReason` → `Extract<E, { reason: { name: string } }>['name']`
- `Effect.catchNoSuchElement` → `const x = await use(sub); if (x === undefined) …`
- `Effect.eventually` → `retry(sub, { times: 5 })` from `@better-effect/schedule`: bounded on purpose
- `Effect.matchEager`, `Effect.matchCauseEager`, `Effect.matchCauseEffectEager`, `Effect.mapEager`, `Effect.mapErrorEager`, `Effect.mapBothEager`, `Effect.flatMapEager`, `Effect.catchEager`, `Effect.fnUntracedEager` → the non-eager row of the same name; e.g. `map(sub, f)`
- `Effect.interruptible` → nothing to write: an op that forwards `signal` is abortable by default
- `Effect.uninterruptibleMask`, `Effect.interruptibleMask` → `await use(shield(critical)); await use(abortablePart)`: shield the part, not the whole
- `Effect.withTracerTiming` → nothing to write: OpenTelemetry spans always carry timing
- `Effect.spanAnnotations`, `Effect.spanLinks` → pass them when creating the span: `tracer.startActiveSpan(name, { attributes, links }, fn)`
- `Effect.awaitAllChildren` → `scope(async (group) => { … }, { onExit: 'join' })`: waits for all children before it returns (opt-in; the default is abort, DL-28)
- `Effect.runSync`, `Effect.runSyncWith`, `Effect.runSyncExit`, `Effect.runSyncExitWith` → `await run(op, deps)`; for a synchronous value call a plain function instead of an op
- `Effect.fn` → `ReturnType<typeof loadUser>`
- `Effect.withSupervisor` → nothing to write: no fibers to supervise; observe work with spans (`traced`)
- `Effect.TransactionRetryReason`, `Effect.TransactionMeta`, `Effect.TransactionMetaInner`, `Effect.Transaction` → nothing to write: no transaction journal exists
- `Effect.tx` → synchronous block: `balance.a -= n; balance.b += n` (atomic between `await`s); across awaits: `{ using _lock = await mutex.acquire({ signal }); await use(transfer) }` with `const mutex = semaphore(1)` from `@better-effect/sync`
- `Effect.txRetry` → `while (!ready()) await changed.promise` with `Promise.withResolvers()` or a `channel` from `@better-effect/sync`
- `Effect.Effectify` → `ReturnType<typeof promisify<…>>`

## Use these instead
The control-flow half of this module ships with every JavaScript engine.

- Nothing to install: `async`/`await`, `if`, `for…of`, `try/catch/finally`, `using`, `AbortSignal`, `Promise.withResolvers`; the typed half is `@better-effect/core`.
- [@opentelemetry/api](https://www.npmjs.com/package/@opentelemetry/api): Spans, metrics and context for the tracing/metric rows. The standard better-effect targets directly (CC-07); Apache-2.0.
- [p-map](https://www.npmjs.com/package/p-map): Concurrency-limited mapping over plain promises. For code that has not adopted ops yet; same `AbortSignal` model; MIT.

## Notes and gaps
- How to read the table: about 60 exports map to named `@better-effect/core` APIs; about 90 dissolve into native syntax inside an `op` body (each row shows the line you write); the rest are fibers, causes and eager-evaluation variants that have no meaning without an interpreter (DL-01, DL-27).
- Q-C08-02 (open): how does a body observe a sub-op's typed failure without short-circuiting? `use` short-circuits; `settle` gives four kinds including defect and aborted. Many upstream functions (`result`, `option`, `match`, `partition`, `validate`, `isFailure`) only need ok/failure. Proposal to decide: a context function `attempt(sub): Promise<Result<A, E>>` (same E/R subset check as `use`, defects and aborts still propagate). Related inconsistency: G2 writes `settle(op)` while R3 writes `settle(use(…))`; rows below write `settle(sub)` and assume it is called from a body.
- Q-C08-03 (decided DL-59, 30 Nov): upstream has `race`/`raceAll` (first success wins) and `raceFirst`/`raceAllFirst` (first to settle). better-effect keeps both meanings with JavaScript names: `race` is first to settle (like `Promise.race`), `any` is first success (like `Promise.any`). Migration maps Effect's `race`/`raceAll` to `any` and `raceFirst`/`raceAllFirst` to `race`. Losers are aborted in both cases.
- Q-C08-04 (open): detached work. `forkDetach` and `runFork` start work that outlives its caller. Structured concurrency (RT-02) has no place for that, yet serverless code needs "respond now, finish telemetry later" (`ctx.waitUntil` on Workers, similar on Lambda extensions). Is there a sanctioned form, for example an application-lifetime scope owned by `wire()` (`waitUntil(op)`) plus recipe support for `waitUntil`, or is it banned with a lint rule (`no-floating-op`)? Related to Q-C09-01 (abort handle on spawn).
- N-C08-02 (new-in-be): `shield(op)` in `@better-effect/core`: run a sub-op with a signal that is not linked to the caller's, so a commit or compensation step finishes once started. Rationale: with cooperative cancellation (CC-02) this is the only meaning left of `uninterruptible`, and R3's compensation ("delete the endpoint if seeding failed") needs it when the trigger was an abort. Cost: one export.
- N-C08-03 (new-in-be): type helpers `ValueOf<typeof op>` and `ErrorOf<typeof op>` next to the existing `Deps<op>` (G2 5.2). Rationale: library authors and `recover` handlers need to name these without re-declaring them; types only, zero bytes.
- Q-C08-01 (see Cause): the result of `timeout` without `orElse`.
- Unbounded retry (`eventually`) is deliberately not offered: every retry is bounded (CC-06).
- `runSync` has no counterpart: an op is an async function (DL-01). Code that needs a synchronous value (module-level config, React render) computes it without an op or awaits at the composition root. R3 used `runSync` three times, all in tests and config reads, all trivially awaitable.
- Logging rows map to the application's logger port or `console`; better-effect ships no logger (CC-07). Log annotations become logger child bindings or span attributes.
- Software transactional memory (`tx`, `txRetry`, `Transaction`) is not carried over: JavaScript runs one callback at a time, so a synchronous block between two `await`s is already atomic; cross-`await` exclusion is `semaphore(1)` from `@better-effect/sync`.
- Named ops and spans: `Effect.fn('name')` gives a traced, named function. G2 says "named ops get spans automatically" but does not say how an op gets its name; rows below use `traced('loadUser', op)` from `@better-effect/opentelemetry`. Worth one line in G2.
- In the snippets, `sub` is another op, and `use`, `fail`, `deps`, `signal`, `now`, `sleep` come from the body context.

---
<!-- file: api/packages/effect/Effectable.md -->

# packages/effect/Effectable → better-effect
Upstream purpose: Low-level building blocks for making your own objects behave as effects: the effect prototype, an abstract base class and a mixin.
Module disposition: not-needed → an `Op` is a function; anything that wants to "be an op" exposes one as a property or is one
Package fate: see package summary

## Exports (3)
| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Prototype` | const | `not-needed` | nothing to write: `op<{ errors: E; deps: R }>('loadUser')(async () => value)` creates an op; there is no prototype | No interpreted effect object (DL-01) |
| `Class` | class | `not-needed` | `class Job { readonly run = op<{ deps: JobDeps }>('run')(async ({ deps }) => { … }) }` and `await use(job.run)` | Composition instead of inheritance from an effect base class |
| `Mixin` | const | `not-needed` | `Object.assign(existing, { run: op<…>('run')(async () => …) })` | Attach an op as a property instead of mixing in a prototype |

## You already have this
Three ways to make an object pretend to be an effect. An op is a function, so the pretending is over.

**The concept is gone; this is what you write instead (`not-needed`, 3)**

- `Effectable.Prototype` → nothing to write: `op<{ errors: E; deps: R }>('loadUser')(async () => value)` creates an op; there is no prototype
- `Effectable.Class` → `class Job { readonly run = op<{ deps: JobDeps }>('run')(async ({ deps }) => { … }) }` and `await use(job.run)`
- `Effectable.Mixin` → `Object.assign(existing, { run: op<…>('run')(async () => …) })`

## Use these instead
There is nothing to install in order to write a function.

- Nothing to install: `const loadUser = op<…>('loadUser')(async (ctx) => …)`: the op is the value; put it on a class as a property if you like classes.

## Notes and gaps
- Upstream needs this because effects are interpreted data with a hidden prototype. With DL-01 there is no prototype to inherit; C-07 additionally rules out class-expression patterns in public APIs.
- Library authors expose ops as plain exported functions returning `Op` (G1 stakeholders: "expose Ops without forcing consumers to adopt better-effect").

---
<!-- file: api/packages/effect/Equal.md -->

# packages/effect/Equal → better-effect
Upstream purpose: A structural-equality protocol: a symbol-keyed method objects implement, a deep `equals` function that uses it (falling back to structural comparison), helpers to build comparison-based maps/sets, and escape hatches for reference equality.
Module disposition: not-needed → `===` / `Object.is` for identity, explicit key functions where better-effect compares (`memo`'s `key`), and a deep-equal function from the test runner or a utility library where structure matters
Package fate: see package summary

## Exports (9)
| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `symbol` | const | `not-needed` | nothing to write: delete the `[Equal.symbol]` method; give the type a `key` if it must be compared: `get key() { return `symbol{this.tenant}:symbol{this.id}` }` | No equality protocol |
| `Equal` | interface | `not-needed` | `type Keyed = { readonly key: string }` where identity-by-value is a domain concept |  |
| `equals` | function | `not-needed` | `a === b`; by value: `a.key === b.key`; deep: `isDeepStrictEqual(a, b)` from `node:util` or `isEqual(a, b)` from a utility library | Pick the comparison that the domain means |
| `makeCompareMap` | function | `platform` | `new Map(items.map((x) => [keyOf(x), x]))` | Key by a derived primitive |
| `makeCompareSet` | function | `platform` | `new Set(items.map(keyOf))` |  |
| `isEqual` | const | `not-needed` | `'key' in x` for your own keyed types | Nothing implements a protocol |
| `asEquivalence` | const | `platform` | `(a, b) => a === b` (or `isDeepStrictEqual`) |  |
| `byReference` | const | `not-needed` | nothing to write: objects compare by reference already | The opt-out is the default |
| `byReferenceUnsafe` | const | `not-needed` | nothing to write: objects compare by reference already | The opt-out is the default |

## You already have this
A protocol so that two objects can discuss whether they are the same. `===` has a shorter meeting.

**Built into the language or runtime (`platform`, 3)**

- `Equal.makeCompareMap` → `new Map(items.map((x) => [keyOf(x), x]))`
- `Equal.makeCompareSet` → `new Set(items.map(keyOf))`
- `Equal.asEquivalence` → `(a, b) => a === b` (or `isDeepStrictEqual`)

**The concept is gone; this is what you write instead (`not-needed`, 6)**

- `Equal.symbol` → nothing to write: delete the `[Equal.symbol]` method; give the type a `key` if it must be compared: `get key() { return `symbol{this.tenant}:symbol{this.id}` }`
- `Equal.Equal` → `type Keyed = { readonly key: string }` where identity-by-value is a domain concept
- `Equal.equals` → `a === b`; by value: `a.key === b.key`; deep: `isDeepStrictEqual(a, b)` from `node:util` or `isEqual(a, b)` from a utility library
- `Equal.isEqual` → `'key' in x` for your own keyed types
- `Equal.byReference`, `Equal.byReferenceUnsafe` → nothing to write: objects compare by reference already

## Use these instead
Deep equality is one function, and your test runner already brought one.

- Nothing to install: `===`, `Object.is`, `isDeepStrictEqual` from `node:util`, and `assert.deepStrictEqual` / `expect(a).toEqual(b)` in tests.
- [es-toolkit](https://www.npmjs.com/package/es-toolkit): `isEqual(a, b)` deep comparison for runtime code on any platform. One tree-shakeable function, handles Map/Set/Date/typed arrays; MIT.

## Notes and gaps
- better-effect never compares user values structurally: `memo` and `batch` take a `key` function returning a string or primitive, and `NamedError` errors are matched by `name`.
- Upstream collections keyed by structural equality (HashMap/HashSet) are replaced by `Map`/`Set` keyed by a derived primitive key: `new Map(items.map((x) => [keyOf(x), x]))`.

---
<!-- file: api/packages/effect/Equivalence.md -->

# packages/effect/Equivalence → better-effect
Upstream purpose: A type class for "are these two values equivalent": a function type, instances for primitives and dates, and combinators to build instances for tuples, arrays, structs and records or by mapping the input.
Module disposition: not-needed → a plain function `(a: T, b: T) => boolean`
Package fate: see package summary

## Exports (17)
| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Equivalence` | type | `not-needed` | `type Eq<T> = (a: T, b: T) => boolean` as a local alias | No type-class objects (RC-4) |
| `EquivalenceTypeLambda` | interface | `not-needed` | nothing to write: delete the import | No HKT encoding |
| `make` | const | `not-needed` | the function itself: `(a: User, b: User) => a.id === b.id` |  |
| `strictEqual` | const | `platform` | `(a, b) => a === b` |  |
| `String` | const | `platform` | `a === b` | `Number`: decide about `NaN` yourself (`Object.is(a, b)`) |
| `Number` | const | `platform` | `a === b` | `Number`: decide about `NaN` yourself (`Object.is(a, b)`) |
| `Boolean` | const | `platform` | `a === b` | `Number`: decide about `NaN` yourself (`Object.is(a, b)`) |
| `BigInt` | const | `platform` | `a === b` | `Number`: decide about `NaN` yourself (`Object.is(a, b)`) |
| `combine` | const | `platform` | `(a, b) => eq1(a, b) && eq2(a, b)` |  |
| `combineAll` | const | `platform` | `(a, b) => eqs.every((eq) => eq(a, b))` |  |
| `mapInput` | const | `platform` | `(a, b) => eq(f(a), f(b))`, e.g. `(a, b) => a.id === b.id` |  |
| `Tuple` | function | `platform` | `(a, b) => eqX(a[0], b[0]) && eqY(a[1], b[1])` |  |
| `Array` | re-export | `platform` | `(a, b) => a.length === b.length && a.every((x, i) => eq(x, b[i]))` |  |
| `Struct` | function | `platform` | `(a, b) => a.id === b.id && a.name === b.name` |  |
| `Record` | function | `platform` | `(a, b) => Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((k) => eq(a[k], b[k]))` |  |
| `makeReducer` | function | `not-needed` | `(a, b) => eqs.every((eq) => eq(a, b))` | No Reducer type class |
| `Date` | const | `platform` | `a.getTime() === b.getTime()`; Temporal: `Temporal.Instant.compare(a, b) === 0` | Node 24 (C-02; floor is Node ≥ 24, DL-36): no native `Temporal`; use ms numbers and `Date`, or opt in to `temporal-polyfill`. |

## You already have this
A type alias for a function returning boolean, plus a toolkit for assembling such functions out of smaller such functions.

**Built into the language or runtime (`platform`, 13)**

- `Equivalence.strictEqual` → `(a, b) => a === b`
- `Equivalence.String`, `Equivalence.Number`, `Equivalence.Boolean`, `Equivalence.BigInt` → `a === b`
- `Equivalence.combine` → `(a, b) => eq1(a, b) && eq2(a, b)`
- `Equivalence.combineAll` → `(a, b) => eqs.every((eq) => eq(a, b))`
- `Equivalence.mapInput` → `(a, b) => eq(f(a), f(b))`, e.g. `(a, b) => a.id === b.id`
- `Equivalence.Tuple` → `(a, b) => eqX(a[0], b[0]) && eqY(a[1], b[1])`
- `Equivalence.Array` → `(a, b) => a.length === b.length && a.every((x, i) => eq(x, b[i]))`
- `Equivalence.Struct` → `(a, b) => a.id === b.id && a.name === b.name`
- `Equivalence.Record` → `(a, b) => Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((k) => eq(a[k], b[k]))`
- `Equivalence.Date` → `a.getTime() === b.getTime()`; Temporal: `Temporal.Instant.compare(a, b) === 0` (Node 24 (C-02; floor is Node ≥ 24, DL-36): no native `Temporal`; use ms numbers and `Date`, or opt in to `temporal-polyfill`)

**The concept is gone; this is what you write instead (`not-needed`, 4)**

- `Equivalence.Equivalence` → `type Eq<T> = (a: T, b: T) => boolean` as a local alias
- `Equivalence.EquivalenceTypeLambda` → nothing to write: delete the import
- `Equivalence.make` → the function itself: `(a: User, b: User) => a.id === b.id`
- `Equivalence.makeReducer` → `(a, b) => eqs.every((eq) => eq(a, b))`

## Use these instead
No package required to compare two values.

- Nothing to install: `===`, `Object.is`, `Array.prototype.every`, `isDeepStrictEqual` from `node:util`.
- [es-toolkit](https://www.npmjs.com/package/es-toolkit): `isEqual` and `isEqualWith` for deep or customised comparison. Plain functions, any runtime; MIT.

## Notes and gaps
- No better-effect API takes an equivalence object. Where upstream APIs accept one (`dedupeWith`, `containsWith`, cache keys) the replacements take a plain predicate or a `key` function.

> Synced from Google Drive (master) at H12, 2026-12-01; do not edit here — edit on Drive. (Placed at the end, not the top: lint mapping provenance tests refer to line numbers of these files.)
