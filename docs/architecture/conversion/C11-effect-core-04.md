# Conversion bundle C11-effect-core-04 (C11-effect-core-04 (R6 ledger fixes 29 Nov))


---
<!-- file: api/packages/effect/Record.md -->

# packages/effect/Record → better-effect

Upstream purpose: Helpers for plain objects used as dictionaries: build from iterables, read/modify/remove keys immutably, map/filter/partition/reduce entries, set-like union/intersection/difference, and Equivalence/Reducer instances.

Module disposition: platform → `Object.entries` / `Object.fromEntries` / `Object.keys` / `Object.hasOwn` / `Object.groupBy`, spread and rest destructuring (or a `Map` when keys are dynamic)

Package fate: see package summary

## Exports (45)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `ReadonlyRecord` | type | `platform` | `Readonly<Record<K, V>>` | Built-in utility types |
| `ReadonlyRecord` | namespace | `not-needed` | Nothing to write; key types are `string` or a literal union `"a" \| "b"` | Type helpers for non-literal keys |
| `ReadonlyRecordTypeLambda` | interface | `not-needed` | Nothing to write; there is no HKT encoding (CC-09) | No type lambdas |
| `empty` | const | `platform` | `{}` (typed: `const r: Record<string, number> = {}`) |  |
| `isEmptyRecord` | const | `platform` | `Object.keys(r).length === 0` |  |
| `isEmptyReadonlyRecord` | const | `platform` | `Object.keys(r).length === 0` | Same check; `readonly` is a type-level matter |
| `fromIterableWith` | const | `platform` | `Object.fromEntries(xs.map((x) => [keyOf(x), valueOf(x)]))` | For a lazy iterable: `Iterator.from(xs).map(f)` |
| `fromIterableBy` | const | `platform` | `Object.fromEntries(xs.map((x) => [x.id, x]))` |  |
| `fromEntries` | const | `platform` | `Object.fromEntries(entries)` |  |
| `collect` | const | `platform` | `Object.entries(r).map(([k, v]) => f(k, v))` |  |
| `toEntries` | const | `platform` | `Object.entries(r)` |  |
| `size` | const | `platform` | `Object.keys(r).length` |  |
| `has` | const | `platform` | `Object.hasOwn(r, key)` |  |
| `get` | const | `platform` | `r[key]` (`V \| undefined` under `noUncheckedIndexedAccess`); guard with `Object.hasOwn(r, key)` for untrusted keys | No Option |
| `modify` | const | `platform` | `Object.hasOwn(r, k) ? { ...r, [k]: f(r[k]) } : undefined` | `undefined` replaces the upstream `None` |
| `replace` | const | `platform` | `Object.hasOwn(r, k) ? { ...r, [k]: v } : undefined` |  |
| `remove` | const | `platform` | `const { [k]: _removed, ...rest } = r` |  |
| `pop` | const | `platform` | `const { [k]: value, ...rest } = r` (check `Object.hasOwn(r, k)` first if the key may be absent) |  |
| `map` | const | `platform` | `Object.fromEntries(Object.entries(r).map(([k, v]) => [k, f(v, k)]))` |  |
| `mapKeys` | const | `platform` | `Object.fromEntries(Object.entries(r).map(([k, v]) => [f(k, v), v]))` |  |
| `mapEntries` | const | `platform` | `Object.fromEntries(Object.entries(r).map(([k, v]) => f(v, k)))` |  |
| `filterMap` | const | `platform` | `Object.fromEntries(Object.entries(r).flatMap(([k, v]) => { const b = f(v, k); return b === undefined ? [] : [[k, b]]; }))` |  |
| `filter` | const | `platform` | `Object.fromEntries(Object.entries(r).filter(([k, v]) => pred(v, k)))` |  |
| `getSomes` | const | `platform` | `Object.fromEntries(Object.entries(r).filter(([, v]) => v !== undefined))` | Optional values are `T \| undefined` |
| `getFailures` | const | `platform` | `Object.fromEntries(Object.entries(r).flatMap(([k, x]) => (x.kind === 'ok' ? [] : [[k, x.error]])))` | On a record of `Result`s |
| `getSuccesses` | const | `platform` | `Object.fromEntries(Object.entries(r).flatMap(([k, x]) => (x.kind === 'ok' ? [[k, x.value]] : [])))` |  |
| `partition` | const | `platform` | `const { yes = [], no = [] } = Object.groupBy(Object.entries(r), ([k, v]) => (pred(v, k) ? "yes" : "no"))`, then `Object.fromEntries` on each side |  |
| `separate` | const | `platform` | `const { ok = [], bad = [] } = Object.groupBy(Object.entries(r), ([, x]) => (x.kind === 'ok' ? "ok" : "bad"))` |  |
| `keys` | const | `platform` | `Object.keys(r)` |  |
| `values` | const | `platform` | `Object.values(r)` |  |
| `set` | const | `platform` | `{ ...r, [k]: v }` |  |
| `assignProperty` | const | `platform` | `Object.defineProperty(obj, key, { value, writable: true, enumerable: true, configurable: true })` (safe for `__proto__`), or `obj[key] = value` |  |
| `isSubrecordBy` | const | `platform` | `Object.entries(a).every(([k, v]) => Object.hasOwn(b, k) && same(v, b[k]))` |  |
| `isSubrecord` | const | `platform` | `Object.entries(a).every(([k, v]) => Object.hasOwn(b, k) && b[k] === v)` |  |
| `reduce` | const | `platform` | `Object.entries(r).reduce((acc, [k, v]) => f(acc, v, k), init)` |  |
| `every` | const | `platform` | `Object.entries(r).every(([k, v]) => pred(v, k))` |  |
| `some` | const | `platform` | `Object.entries(r).some(([k, v]) => pred(v, k))` |  |
| `union` | const | `platform` | `const out = { ...a }; for (const [k, v] of Object.entries(b)) out[k] = Object.hasOwn(a, k) ? combine(a[k], v) : v` |  |
| `intersection` | const | `platform` | `Object.fromEntries(Object.entries(a).flatMap(([k, v]) => (Object.hasOwn(b, k) ? [[k, combine(v, b[k])]] : [])))` |  |
| `difference` | const | `platform` | `Object.fromEntries([...Object.entries(a).filter(([k]) => !Object.hasOwn(b, k)), ...Object.entries(b).filter(([k]) => !Object.hasOwn(a, k))])` | Upstream keeps keys present in exactly one side |
| `makeEquivalence` | const | `not-needed` | `const same = (a, b) => Object.keys(a).length === Object.keys(b).length && Object.entries(a).every(([k, v]) => Object.hasOwn(b, k) && eq(v, b[k]))` | No Equivalence type class; a plain function |
| `singleton` | const | `platform` | `{ [key]: value }` | A computed key. That is the whole function |
| `makeReducerUnion` | function | `not-needed` | `records.reduce((acc, r) => { for (const [k, v] of Object.entries(r)) acc[k] = k in acc ? combine(acc[k], v) : v; return acc; }, {})` | No Reducer type class |
| `makeReducerIntersection` | function | `not-needed` | `records.reduce((acc, r) => Object.fromEntries(Object.entries(acc).flatMap(([k, v]) => (Object.hasOwn(r, k) ? [[k, combine(v, r[k])]] : []))))` | No Reducer type class |
| `findFirst` | const | `platform` | `Object.entries(r).find(([k, v]) => pred(v, k))` (`[K, V] \| undefined`) |  |

## You already have this

Forty-five functions for the thing `{}` already is. `Object.entries` and a spread do most of the lifting.

**The concept is gone; write this instead** (`not-needed`, 5)

- `Record.ReadonlyRecord` (namespace) → Nothing to write; key types are `string` or a literal union `"a" | "b"`
- `Record.ReadonlyRecordTypeLambda` → Nothing to write; there is no HKT encoding (CC-09)
- `Record.makeEquivalence` → `const same = (a, b) => Object.keys(a).length === Object.keys(b).length && Object.entries(a).every(([k, v]) => Object.hasOwn(b, k) && eq(v, b[k]))`
- `Record.makeReducerUnion` → `records.reduce((acc, r) => { for (const [k, v] of Object.entries(r)) acc[k] = k in acc ? combine(acc[k], v) : v; return acc; }, {})`
- `Record.makeReducerIntersection` → `records.reduce((acc, r) => Object.fromEntries(Object.entries(acc).flatMap(([k, v]) => (Object.hasOwn(r, k) ? [[k, combine(v, r[k])]] : []))))`

**The platform already does it** (`platform`, 40)

- `Record.ReadonlyRecord` (type) → `Readonly<Record<K, V>>`
- `Record.empty` → `{}` (typed: `const r: Record<string, number> = {}`)
- `Record.isEmptyRecord` → `Object.keys(r).length === 0`
- `Record.isEmptyReadonlyRecord` → `Object.keys(r).length === 0`
- `Record.fromIterableWith` → `Object.fromEntries(xs.map((x) => [keyOf(x), valueOf(x)]))`
- `Record.fromIterableBy` → `Object.fromEntries(xs.map((x) => [x.id, x]))`
- `Record.fromEntries` → `Object.fromEntries(entries)`
- `Record.collect` → `Object.entries(r).map(([k, v]) => f(k, v))`
- `Record.toEntries` → `Object.entries(r)`
- `Record.size` → `Object.keys(r).length`
- `Record.has` → `Object.hasOwn(r, key)`
- `Record.get` → `r[key]` (`V | undefined` under `noUncheckedIndexedAccess`); guard with `Object.hasOwn(r, key)` for untrusted keys
- `Record.modify` → `Object.hasOwn(r, k) ? { ...r, [k]: f(r[k]) } : undefined`
- `Record.replace` → `Object.hasOwn(r, k) ? { ...r, [k]: v } : undefined`
- `Record.remove` → `const { [k]: _removed, ...rest } = r`
- `Record.pop` → `const { [k]: value, ...rest } = r` (check `Object.hasOwn(r, k)` first if the key may be absent)
- `Record.map` → `Object.fromEntries(Object.entries(r).map(([k, v]) => [k, f(v, k)]))`
- `Record.mapKeys` → `Object.fromEntries(Object.entries(r).map(([k, v]) => [f(k, v), v]))`
- `Record.mapEntries` → `Object.fromEntries(Object.entries(r).map(([k, v]) => f(v, k)))`
- `Record.filterMap` → `Object.fromEntries(Object.entries(r).flatMap(([k, v]) => { const b = f(v, k); return b === undefined ? [] : [[k, b]]; }))`
- `Record.filter` → `Object.fromEntries(Object.entries(r).filter(([k, v]) => pred(v, k)))`
- `Record.getSomes` → `Object.fromEntries(Object.entries(r).filter(([, v]) => v !== undefined))`
- `Record.getFailures` → `Object.fromEntries(Object.entries(r).flatMap(([k, x]) => (x.kind === 'ok' ? [] : [[k, x.error]])))`
- `Record.getSuccesses` → `Object.fromEntries(Object.entries(r).flatMap(([k, x]) => (x.kind === 'ok' ? [[k, x.value]] : [])))`
- `Record.partition` → `const { yes = [], no = [] } = Object.groupBy(Object.entries(r), ([k, v]) => (pred(v, k) ? "yes" : "no"))`, then `Object.fromEntries` on each side
- `Record.separate` → `const { ok = [], bad = [] } = Object.groupBy(Object.entries(r), ([, x]) => (x.kind === 'ok' ? "ok" : "bad"))`
- `Record.keys` → `Object.keys(r)`
- `Record.values` → `Object.values(r)`
- `Record.set` → `{ ...r, [k]: v }`
- `Record.assignProperty` → `Object.defineProperty(obj, key, { value, writable: true, enumerable: true, configurable: true })` (safe for `__proto__`), or `obj[key] = value`
- `Record.isSubrecordBy` → `Object.entries(a).every(([k, v]) => Object.hasOwn(b, k) && same(v, b[k]))`
- `Record.isSubrecord` → `Object.entries(a).every(([k, v]) => Object.hasOwn(b, k) && b[k] === v)`
- `Record.reduce` → `Object.entries(r).reduce((acc, [k, v]) => f(acc, v, k), init)`
- `Record.every` → `Object.entries(r).every(([k, v]) => pred(v, k))`
- `Record.some` → `Object.entries(r).some(([k, v]) => pred(v, k))`
- `Record.union` → `const out = { ...a }; for (const [k, v] of Object.entries(b)) out[k] = Object.hasOwn(a, k) ? combine(a[k], v) : v`
- `Record.intersection` → `Object.fromEntries(Object.entries(a).flatMap(([k, v]) => (Object.hasOwn(b, k) ? [[k, combine(v, b[k])]] : [])))`
- `Record.difference` → `Object.fromEntries([...Object.entries(a).filter(([k]) => !Object.hasOwn(b, k)), ...Object.entries(b).filter(([k]) => !Object.hasOwn(a, k))])`
- `Record.singleton` → `{ [key]: value }`
- `Record.findFirst` → `Object.entries(r).find(([k, v]) => pred(v, k))` (`[K, V] | undefined`)

## Use these instead

A dictionary toolbox with Option on the way out. `Object.fromEntries(Object.entries(r).map(…))` is longer to type and shorter to explain.

- Nothing to install: `Object.entries`, `Object.fromEntries`, `Object.groupBy`, `Object.hasOwn`, object spread; `Map` for dynamic keys
- [es-toolkit](https://www.npmjs.com/package/es-toolkit): `mapValues`, `mapKeys`, `pickBy`, `omitBy`, `invert` for plain objects. Fits because: small tree-shakeable functions on plain data, no wrapper types, MIT.
- [remeda](https://www.npmjs.com/package/remeda): typed object helpers (`mapValues`, `pickBy`, `entries`) with good literal-key inference. Fits because: plain functions, no runtime model, MIT; optional.

## Notes and gaps

- No `Record` module in better-effect (DL-03, QG-01): a record is a plain object type `Record<K, V>` and everything here is one or two platform expressions.
- Absence is `undefined`, not Option: lookups return `V | undefined` (turn on `noUncheckedIndexedAccess` so the compiler agrees).
- Where upstream returned `Option<Record>` from `modify` / `replace` / `pop` to signal a missing key, the plain form checks `Object.hasOwn` first and branches.
- For dictionaries with keys that come from user input, prefer `Map`: no prototype keys to trip over, and `Map.groupBy` exists.

---
<!-- file: api/packages/effect/Redactable.md -->

# packages/effect/Redactable → better-effect

Upstream purpose: A symbol-keyed protocol that lets an object supply a safe stand-in for itself when it is logged or inspected, optionally depending on the current fiber context.

Module disposition: not-needed → `toJSON()` (and Node's `util.inspect.custom`) on the class that holds the sensitive field, plus redaction paths in the logger; secrets themselves use the `redacted` wrapper proposed for `@better-effect/config`

Package fate: see package summary

## Exports (6)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `symbolRedactable` | const | `not-needed` | `toJSON() { return { ...this, token: "<redacted>" }; }` on the class | The standard hook every serialiser and logger already calls |
| `Redactable` | interface | `not-needed` | `interface Loggable { toJSON(): unknown }` | If you want a name for it |
| `isRedactable` | const | `platform` | `typeof (x as { toJSON?: unknown })?.toJSON === "function"` | Rarely needed: `JSON.stringify` checks for you |
| `redact` | function | `platform` | `JSON.parse(JSON.stringify(x))` to get the safe copy; normally just `logger.info(x)` | The logger calls `toJSON` |
| `getRedacted` | function | `platform` | `x.toJSON()` |  |
| `currentFiberTypeId` | const | `not-needed` | Nothing to write; there is no "current fiber" global to read (DL-01) | Internal upstream detail |

## You already have this

A private symbol so objects can describe how to hide themselves. JavaScript has had `toJSON` for that since 2009.

**The concept is gone; write this instead** (`not-needed`, 3)

- `Redactable.symbolRedactable` → `toJSON() { return { ...this, token: "<redacted>" }; }` on the class
- `Redactable.Redactable` → `interface Loggable { toJSON(): unknown }`
- `Redactable.currentFiberTypeId` → Nothing to write; there is no "current fiber" global to read (DL-01)

**The platform already does it** (`platform`, 3)

- `Redactable.isRedactable` → `typeof (x as { toJSON?: unknown })?.toJSON === "function"`
- `Redactable.redact` → `JSON.parse(JSON.stringify(x))` to get the safe copy; normally just `logger.info(x)`
- `Redactable.getRedacted` → `x.toJSON()`

## Use these instead

A redaction protocol only one logger understands. Real loggers already take a list of paths to blank out.

- Nothing to install: `toJSON()` on the class, `Symbol.for("nodejs.util.inspect.custom")` for `console.log` / `util.inspect`
- [pino](https://www.npmjs.com/package/pino): JSON logger with built-in `redact: ["req.headers.authorization", "*.password"]` paths. Fits because: redaction is logger configuration, not a protocol on every object; plain function calls, MIT.
- [@pinojs/redact](https://www.npmjs.com/package/@pinojs/redact): pino's maintained successor to `fast-redact`; path-based redaction of objects before serialising. Fits because: works with any logger or with `JSON.stringify`, no runtime model, MIT.

## Notes and gaps

- better-effect ships no logger (CC-07), so it needs no protocol between objects and a logger. The application's logger, or OTel Logs, does the redacting.
- The context-dependent part (redaction that reads fiber-local services) has no equivalent: there is no ambient fiber context (DL-01). If redaction depends on the caller, pass that in: `user.toLog({ showEmail: deps.config.debug })`.
- For single secret values (tokens, passwords) use the `redacted(value)` / `reveal(secret)` wrapper proposed for `@better-effect/config`; see the Redacted module.
- Sketch (example only): `class Session { token: string; userId: string; constructor(t: string, u: string) { this.token = t; this.userId = u; } toJSON() { return { userId: this.userId, token: "<redacted>" }; } }`

---
<!-- file: api/packages/effect/Redacted.md -->

# packages/effect/Redacted → better-effect

Upstream purpose: A wrapper for sensitive values (API keys, passwords) that prints a placeholder instead of the value in logs, string conversion and JSON, with an explicit function to take the value out and one to wipe it.

Module disposition: new-in-be → `@better-effect/config` `redacted(value)` / `reveal(secret)` / type `Redacted<T>` (proposal recorded in the page batches; reused here)

Package fate: see package summary

## Exports (7)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Redacted` | interface | `new-in-be` | `Redacted<T>` type from `@better-effect/config` | Existing proposal (`redacted` / `reveal`) |
| `Redacted` | namespace | `not-needed` | `type Revealed<R> = R extends Redacted<infer T> ? T : never` if you need it; usually you already know `T` | Type-level helper for the wrapped type |
| `isRedacted` | const | `open` | Q-C11-01: export `isRedacted(x)` from `@better-effect/config`? Today: keep the type static and never need the guard, e.g. `function send(key: Redacted<string>)` | Guard is useful for logger serialisers only |
| `make` | const | `new-in-be` | `redacted(value)` from `@better-effect/config` | Existing proposal; an optional label could follow: `redacted(value, { label: "API_KEY" })` |
| `value` | const | `new-in-be` | `reveal(secret)` from `@better-effect/config` | Existing proposal; the one greppable place where a secret leaves its wrapper |
| `wipeUnsafe` | const | `open` | Q-C11-01: wipe as `Symbol.dispose` on the wrapper (`using key = redacted(raw)`)? Today: let the wrapper go out of scope; for bytes `bytes.fill(0)` | Strings cannot be zeroed in JS |
| `makeEquivalence` | const | `platform` | `crypto.timingSafeEqual(enc.encode(reveal(a)), enc.encode(reveal(b)))` with `const enc = new TextEncoder()` (check lengths first) | No Equivalence type class; and secrets want constant-time comparison anyway |

## You already have this

The idea is sound: a secret should not print itself. The wrapper is twenty lines; it just has to exist exactly once.

**The concept is gone; write this instead** (`not-needed`, 1)

- `Redacted.Redacted` (namespace) → `type Revealed<R> = R extends Redacted<infer T> ? T : never` if you need it; usually you already know `T`

**The platform already does it** (`platform`, 1)

- `Redacted.makeEquivalence` → `crypto.timingSafeEqual(enc.encode(reveal(a)), enc.encode(reveal(b)))` with `const enc = new TextEncoder()` (check lengths first)

## Notes and gaps

- Reuses the existing proposal: `@better-effect/config` `redacted(value)`, `reveal(secret)` and type `Redacted<T>`. The wrapper's `toString`, `toJSON` and `util.inspect` output is a placeholder. G1's parity table has no row for this yet (already on the reconciliation list).
- `config(schema, source)` should return secret fields already wrapped; how a field is marked secret with an arbitrary Standard Schema validator is the open question recorded by the page batch (wrapper schema vs a `secrets: [...]` option).
- Q-C11-01 (open): does the proposal include a guard and a wipe? Suggested: `isRedacted(x)` for logger integrations, and make `Redacted<T>` implement `Symbol.dispose` so `using key = redacted(raw)` forgets the value at the end of the block. A string cannot be zeroed in JS, so "wipe" only drops the reference; byte secrets (`Uint8Array`) can be `fill(0)`-ed.
- Comparing secrets: do not compare revealed strings with `===` on a hot authentication path; use `crypto.timingSafeEqual` on their byte encodings.
- Sketch (example only): `const apiKey = redacted(process.env.API_KEY!); console.log(String(apiKey)); // "<redacted>"; await fetch(url, { headers: { authorization: "Bearer " + reveal(apiKey) }, signal });`

---
<!-- file: api/packages/effect/Reducer.md -->

# packages/effect/Reducer → better-effect

Upstream purpose: A type class pairing a binary combine function with an initial value (a monoid), with a constructor and a helper that swaps the argument order; used to fold collections.

Module disposition: not-needed → `Array.prototype.reduce(fn, initial)` with a plain function and a plain initial value

Package fate: see package summary

## Exports (3)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Reducer` | interface | `not-needed` | `type Fold<A> = { combine: (a: A, b: A) => A; initial: A }` if you must pass both together; normally two arguments to `reduce` |  |
| `make` | function | `platform` | `xs.reduce((a, b) => a + b, 0)` |  |
| `flip` | function | `platform` | `xs.reduce((a, b) => combine(b, a), initial)` or `xs.reduceRight(combine, initial)` |  |

## You already have this

A monoid, formally introduced. `xs.reduce((a, b) => a + b, 0)` has been getting on fine without the paperwork.

**The concept is gone; write this instead** (`not-needed`, 1)

- `Reducer.Reducer` → `type Fold<A> = { combine: (a: A, b: A) => A; initial: A }` if you must pass both together; normally two arguments to `reduce`

**The platform already does it** (`platform`, 2)

- `Reducer.make` → `xs.reduce((a, b) => a + b, 0)`
- `Reducer.flip` → `xs.reduce((a, b) => combine(b, a), initial)` or `xs.reduceRight(combine, initial)`

## Use these instead

A type class for "a function and a starting value". Arrays have taken exactly those two arguments since ES5.

- Nothing to install: `Array.prototype.reduce` / `reduceRight`, `Iterator.prototype.reduce` (ES2025), `Math.max(...xs)`, `Math.min(...xs)`
- [es-toolkit](https://www.npmjs.com/package/es-toolkit): `sum`, `sumBy`, `maxBy`, `minBy`, `mean` for the folds people actually write. Fits because: plain functions over arrays, tree-shakeable, MIT.

## Notes and gaps

- No type classes in better-effect (DL-04, CC-08). Where an API needs a combine step it takes a function argument and, if needed, an initial value.
- The Reducer instances scattered over upstream modules (`Number.ReducerSum`, `Record.makeReducerUnion`, …) all become the same `reduce` call with the function written inline.

---
<!-- file: api/packages/effect/Ref.md -->

# packages/effect/Ref → better-effect

Upstream purpose: A mutable reference cell whose reads and updates are effects, with atomic get/set/update/modify variants, used to share state between fibers.

Module disposition: platform → a plain variable (`let`) or a `{ current: T }` holder; `semaphore(1)` from `@better-effect/sync` around updates that span an `await`

Package fate: see package summary

## Exports (17)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Ref` | interface | `platform` | `let count = 0`, or `const ref = { current: 0 }` when the cell must be passed around |  |
| `Ref` | namespace | `not-needed` | Nothing to write; the type of the variable is its type |  |
| `makeUnsafe` | const | `platform` | `const ref = { current: initial }` | No safe/unsafe pair: creating a variable is not an effect |
| `make` | const | `platform` | `const ref = { current: initial }` |  |
| `get` | const | `platform` | `ref.current` |  |
| `set` | const | `platform` | `ref.current = value` |  |
| `getAndSet` | const | `platform` | `const old = ref.current; ref.current = value` |  |
| `getAndUpdate` | const | `platform` | `const old = ref.current; ref.current = f(old)` |  |
| `getAndUpdateSome` | const | `platform` | `const old = ref.current; ref.current = f(old) ?? old` |  |
| `setAndGet` | const | `platform` | `const now = (ref.current = value)` | Assignment is an expression |
| `modify` | const | `platform` | `const [out, next] = f(ref.current); ref.current = next` |  |
| `modifySome` | const | `platform` | `const r = f(ref.current); if (r) { ref.current = r[1]; out = r[0]; } else out = fallback` |  |
| `update` | const | `platform` | `ref.current = f(ref.current)` |  |
| `updateAndGet` | const | `platform` | `const now = (ref.current = f(ref.current))` |  |
| `updateSome` | const | `platform` | `ref.current = f(ref.current) ?? ref.current` |  |
| `updateSomeAndGet` | const | `platform` | `const now = (ref.current = f(ref.current) ?? ref.current)` |  |
| `getUnsafe` | const | `platform` | `ref.current` |  |

## You already have this

A variable, wrapped so that reading it is an effect. Seventeen exports; `let` remains undefeated.

**The concept is gone; write this instead** (`not-needed`, 1)

- `Ref.Ref` (namespace) → Nothing to write; the type of the variable is its type

**The platform already does it** (`platform`, 16)

- `Ref.Ref` (interface) → `let count = 0`, or `const ref = { current: 0 }` when the cell must be passed around
- `Ref.makeUnsafe` → `const ref = { current: initial }`
- `Ref.make` → `const ref = { current: initial }`
- `Ref.get` → `ref.current`
- `Ref.set` → `ref.current = value`
- `Ref.getAndSet` → `const old = ref.current; ref.current = value`
- `Ref.getAndUpdate` → `const old = ref.current; ref.current = f(old)`
- `Ref.getAndUpdateSome` → `const old = ref.current; ref.current = f(old) ?? old`
- `Ref.setAndGet` → `const now = (ref.current = value)`
- `Ref.modify` → `const [out, next] = f(ref.current); ref.current = next`
- `Ref.modifySome` → `const r = f(ref.current); if (r) { ref.current = r[1]; out = r[0]; } else out = fallback`
- `Ref.update` → `ref.current = f(ref.current)`
- `Ref.updateAndGet` → `const now = (ref.current = f(ref.current))`
- `Ref.updateSome` → `ref.current = f(ref.current) ?? ref.current`
- `Ref.updateSomeAndGet` → `const now = (ref.current = f(ref.current) ?? ref.current)`
- `Ref.getUnsafe` → `ref.current`

## Use these instead

An atomic reference for a language whose event loop runs one callback at a time. The `let` keyword ships with the runtime.

- Nothing to install: `let`, object fields, closures; `Atomics` + `SharedArrayBuffer` only if you truly share memory between workers
- [async-mutex](https://www.npmjs.com/package/async-mutex): a mutex for read-modify-write sections that cross an `await`. Fits because: optional stand-in until `@better-effect/sync` `semaphore` ships; Promise-based, MIT.

## Notes and gaps

- G1 parity row: "no `Ref` (plain variables)". JavaScript runs one callback at a time, so a synchronous read-modify-write on a variable is already atomic.
- The only real hazard is an update that reads, awaits, then writes. Guard that section with `semaphore(1)` from `@better-effect/sync`: `await using _ = await lock.acquire(signal); state.current = await next(state.current)`.
- Shared mutable state between ops lives in a dep (`deps.counters`), built once in `wire()`; that keeps it visible in the op's declared deps (CC-03) and replaceable in tests.
- The "Some" variants (update only if the function returns a value) become `?? current`: `undefined` means "leave it".

---
<!-- file: api/packages/effect/References.md -->

# packages/effect/References → better-effect

Upstream purpose: The catalogue of built-in fiber-local settings: log level, log annotations and spans, active loggers, tracer and its switches, span annotations and links, stack-frame capture, and scheduler tuning knobs.

Module disposition: not-needed → no ambient reference system: logging settings live on the application's logger, tracing settings on the OpenTelemetry SDK and its context, run options on `run(op, deps, { signal, clock })`

Package fate: see package summary

## Exports (20)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `CurrentTraceLevel` | re-export | `standard` | OTel sampling: `new NodeSDK({ sampler: new ParentBasedSampler({ root: new TraceIdRatioBasedSampler(0.1) }) })`; per span: `span.setAttribute("level", "debug")` | OTel has no span levels; sampling is the standard control |
| `DisablePropagation` | re-export | `standard` | `context.with(suppressTracing(context.active()), () => fetch(url, { signal }))` (`@opentelemetry/core`) | Standard OTel mechanism |
| `MaxOpsBeforeYield` | re-export | `not-needed` | Nothing to configure; in a long sync loop: `if (i % 1000 === 0) await new Promise((r) => setImmediate(r))` | No scheduler (DL-01) |
| `MinimumTraceLevel` | re-export | `standard` | OTel sampler configuration (`OTEL_TRACES_SAMPLER=parentbased_traceidratio`, `OTEL_TRACES_SAMPLER_ARG=0.1`) | Same as CurrentTraceLevel |
| `PreventSchedulerYield` | re-export | `not-needed` | Nothing to write; code between two `await`s already runs without interruption | No scheduler (DL-01) |
| `Tracer` | re-export | `standard` | `trace.getTracer("my-service", version)` from `@opentelemetry/api`; `traced("name", op)` from `@better-effect/otel` uses it | CC-07 |
| `CurrentLogAnnotations` | const | `not-needed` | `const log = deps.log.child({ requestId, tenant })` and pass `log` on | Bound fields are a logger feature |
| `CurrentLogLevel` | const | `not-needed` | `deps.log.info(…)` / `deps.log.warn(…)`: the level is the method you call | No ambient "current level" |
| `CurrentLogSpans` | const | `not-needed` | `const t0 = performance.now(); …; log.info({ ms: performance.now() - t0 }, "loaded")`, or a real span via `traced("load", op)` | Log spans are just elapsed time |
| `CurrentStackFrame` | const | `platform` | Native async stack traces: `new Error("x").stack` already shows the awaiting frames (QG-02) | No captured-frame chain to maintain |
| `MinimumLogLevel` | const | `not-needed` | `pino({ level: process.env.LOG_LEVEL ?? "info" })` | Logger configuration |
| `TracerEnabled` | const | `standard` | Do not register an SDK (the OTel API is a no-op), or set `OTEL_SDK_DISABLED=true` | Standard OTel switch |
| `TracerSpanAnnotations` | const | `standard` | Resource attributes on the SDK for global ones; `trace.getActiveSpan()?.setAttributes({ tenant })` for local ones | Standard OTel |
| `TracerSpanLinks` | const | `standard` | `tracer.startActiveSpan("job", { links: [{ context: origin.spanContext() }] }, fn)` | Standard OTel |
| `TracerTimingEnabled` | const | `not-needed` | Nothing to write; OTel spans always carry start and end timestamps | No switch exists or is needed |
| `UnhandledLogLevel` | const | `platform` | `process.on("unhandledRejection", (e) => log.error(e))` (Node); a defect comes back from `run` as `kind: 'defect'` (DL-27) | The platform reports unhandled rejections |
| `StackFrame` | interface | `platform` | `Error.captureStackTrace(target)` / `error.stack` | Native stacks |
| `CurrentLoggers` | const | `not-needed` | `deps.log` (one logger port in deps); several destinations: `pino(pino.multistream([{ stream: process.stdout }, { stream: file }]))` | CC-03, CC-07 |
| `LogToStderr` | const | `platform` | `pino(pino.destination(2))` or plain `console.error(…)` | File descriptor 2 |
| `Scheduler` | re-export | `not-needed` | Nothing to write; the JS event loop is the scheduler. Tests use the deterministic scheduler of `@better-effect/test` | G2 3.1: no scheduler |

## You already have this

Twenty dials on a runtime better-effect does not have. The ones that mattered were already on your logger and your OTel SDK.

**The concept is gone; write this instead** (`not-needed`, 9)

- `References.MaxOpsBeforeYield` → Nothing to configure; in a long sync loop: `if (i % 1000 === 0) await new Promise((r) => setImmediate(r))`
- `References.PreventSchedulerYield` → Nothing to write; code between two `await`s already runs without interruption
- `References.CurrentLogAnnotations` → `const log = deps.log.child({ requestId, tenant })` and pass `log` on
- `References.CurrentLogLevel` → `deps.log.info(…)` / `deps.log.warn(…)`: the level is the method you call
- `References.CurrentLogSpans` → `const t0 = performance.now(); …; log.info({ ms: performance.now() - t0 }, "loaded")`, or a real span via `traced("load", op)`
- `References.MinimumLogLevel` → `pino({ level: process.env.LOG_LEVEL ?? "info" })`
- `References.TracerTimingEnabled` → Nothing to write; OTel spans always carry start and end timestamps
- `References.CurrentLoggers` → `deps.log` (one logger port in deps); several destinations: `pino(pino.multistream([{ stream: process.stdout }, { stream: file }]))`
- `References.Scheduler` → Nothing to write; the JS event loop is the scheduler. Tests use the deterministic scheduler of `@better-effect/test`

**The platform already does it** (`platform`, 4)

- `References.CurrentStackFrame` → Native async stack traces: `new Error("x").stack` already shows the awaiting frames (QG-02)
- `References.UnhandledLogLevel` → `process.on("unhandledRejection", (e) => log.error(e))` (Node); a defect comes back from `run` as `kind: 'defect'` (DL-27)
- `References.StackFrame` → `Error.captureStackTrace(target)` / `error.stack`
- `References.LogToStderr` → `pino(pino.destination(2))` or plain `console.error(…)`

**An open standard covers it** (`standard`, 7)

- `References.CurrentTraceLevel` → OTel sampling: `new NodeSDK({ sampler: new ParentBasedSampler({ root: new TraceIdRatioBasedSampler(0.1) }) })`; per span: `span.setAttribute("level", "debug")`
- `References.DisablePropagation` → `context.with(suppressTracing(context.active()), () => fetch(url, { signal }))` (`@opentelemetry/core`)
- `References.MinimumTraceLevel` → OTel sampler configuration (`OTEL_TRACES_SAMPLER=parentbased_traceidratio`, `OTEL_TRACES_SAMPLER_ARG=0.1`)
- `References.Tracer` → `trace.getTracer("my-service", version)` from `@opentelemetry/api`; `traced("name", op)` from `@better-effect/otel` uses it
- `References.TracerEnabled` → Do not register an SDK (the OTel API is a no-op), or set `OTEL_SDK_DISABLED=true`
- `References.TracerSpanAnnotations` → Resource attributes on the SDK for global ones; `trace.getActiveSpan()?.setAttributes({ tenant })` for local ones
- `References.TracerSpanLinks` → `tracer.startActiveSpan("job", { links: [{ context: origin.spanContext() }] }, fn)`

## Use these instead

Fiber-local knobs for logging and tracing. Loggers and OpenTelemetry grew their own knobs years ago.

- Nothing to install: `AsyncLocalStorage` (Node, Workers) if you truly need request-scoped ambient values; otherwise pass them in `deps`
- [@opentelemetry/api](https://www.npmjs.com/package/@opentelemetry/api): tracer, active context, span attributes and links. Fits because: CC-07: the only telemetry API better-effect speaks; a no-op until an SDK is registered, Apache-2.0.
- [@opentelemetry/core](https://www.npmjs.com/package/@opentelemetry/core): `suppressTracing(context)` and W3C propagators. Fits because: the standard way to switch propagation off for a call, Apache-2.0.
- [pino](https://www.npmjs.com/package/pino): logger with levels, child loggers (bound fields), multiple destinations. Fits because: log level and annotations are logger state, not runtime state; plain calls, MIT.

## Notes and gaps

- better-effect has exactly three ambient things on the op context: `signal`, `now()` and `sleep()` (CC-02, CC-04). Everything else is explicit: a dep, an option to `run`, or configuration of a third-party SDK.
- There is no own logger (CC-07), so log level, annotations, log spans and logger sets belong to the logger in `deps` (for example a child logger per request).
- Tracer switches map to OpenTelemetry: sampling replaces trace levels, not registering an SDK (or `OTEL_SDK_DISABLED=true`) replaces `TracerEnabled`, `suppressTracing` replaces `DisablePropagation`.
- Scheduler knobs disappear with the scheduler (DL-01). A long synchronous loop yields by awaiting: `await scheduler.yield()` where available, or `await new Promise((r) => setImmediate(r))`.

---
<!-- file: api/packages/effect/RegExp.md -->

# packages/effect/RegExp → better-effect

Upstream purpose: Three helpers around regular expressions: a re-export of the constructor, a type guard, and escaping of special characters in a string.

Module disposition: platform → the global `RegExp`, `instanceof RegExp`, and `RegExp.escape` (ES2025)

Package fate: see package summary

## Exports (3)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `RegExp` | const | `platform` | `RegExp` (the global), or a literal: `/^[a-z]+$/u` |  |
| `isRegExp` | const | `platform` | `x instanceof RegExp` (cross-realm: `Object.prototype.toString.call(x) === "[object RegExp]"`) |  |
| `escape` | const | `platform` | `RegExp.escape(text)`; before ES2025: `text.replace(/[.*+?^${}()\|[\]\\]/g, "\\$&")` |  |

## You already have this

A module that re-exports `RegExp` under the name `RegExp`. Some abstractions are thinner than others.

**The platform already does it** (`platform`, 3)

- `RegExp.RegExp` → `RegExp` (the global), or a literal: `/^[a-z]+$/u`
- `RegExp.isRegExp` → `x instanceof RegExp` (cross-realm: `Object.prototype.toString.call(x) === "[object RegExp]"`)
- `RegExp.escape` → `RegExp.escape(text)`; before ES2025: `text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")`

## Use these instead

Three exports, all of which the language now ships. Even the escape function made it into ES2025.

- Nothing to install: `RegExp`, `RegExp.escape(text)` (ES2025: Node 24+, current browsers), named groups, the `v` flag
- [escape-string-regexp](https://www.npmjs.com/package/escape-string-regexp): escape user text for use inside a pattern on runtimes without `RegExp.escape`. Fits because: one pure function, zero dependencies, MIT; delete it when your floor is ES2025.

## Notes and gaps

- Nothing to provide. C-02 lists Node ≥ 24 as a target and `RegExp.escape` arrived in Node 24, so library code inside `@better-effect/*` that needs escaping uses the one-line replace fallback until the floor moves.

---
<!-- file: api/packages/effect/Request.md -->

# packages/effect/Request → better-effect

Upstream purpose: The data type for one batchable query: a value describing "fetch this" with typed success, error and requirements, constructors for (tagged) request types and classes, and the functions a resolver uses to complete a pending request entry.

Module disposition: package → `@better-effect/cache` `batch(loader)`: the request is the key you pass to the batched function, completion is the loader's return value

Package fate: see package summary

## Exports (21)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Request` | interface | `not-needed` | No request object: `getUser(id)` where `const getUser = batch(loadUsers)` | The key is the request |
| `Any` | type | `not-needed` | Nothing to write; a key is any value (`string`, `{ kind, id }`) |  |
| `Variance` | interface | `not-needed` | Nothing to write; no phantom variance carriers |  |
| `Constructor` | interface | `not-needed` | `(id: string) => getUser(id)`: an ordinary function call | Nothing to construct |
| `Error` | type | `new-in-be` | `ErrorOf<ReturnType<typeof getUser>>` (N-C08-03) | Reuses the proposed type helper |
| `Success` | type | `new-in-be` | `ValueOf<ReturnType<typeof getUser>>` (N-C08-03) | Reuses the proposed type helper |
| `Services` | type | `core` | `Deps<ReturnType<typeof getUser>>` from `@better-effect/core` | Existing helper (G2 5.2) |
| `Result` | type | `core` | `Result<A, E>` from `@better-effect/core` |  |
| `RequestPrototype` | const | `not-needed` | Nothing to write; keys are plain values with no prototype |  |
| `isRequest` | const | `not-needed` | Nothing to check; the loader's parameter type says what a key is |  |
| `of` | const | `not-needed` | `getUser("u_1")`; for object keys just write the literal: `getDoc({ tenant, id })` |  |
| `tagged` | const | `not-needed` | `get({ kind: "user", id })` with `type Key = { kind: "user"; id: string } \| { kind: "team"; id: string }` | A discriminated union replaces tagged requests |
| `Class` | const | `not-needed` | `type UserKey = { id: string }` (a type alias, no class) | C-07: no class-expression patterns |
| `TaggedClass` | const | `not-needed` | `type UserKey = { kind: "user"; id: string }` |  |
| `complete` | const | `package` | Return the answer from the loader: `return ids.map((id) => (rows.has(id) ? ok(rows.get(id)!) : err(new NotFound({ id }))))` | One `Result` per key (contract in Q-C11-02) |
| `completeEffect` | const | `package` | Inside the loader: `return use(allSettled(ids.map(loadOne), { concurrency: 8 }))` | `allSettled` is the existing `@better-effect/core` proposal: one `Result` per input |
| `fail` | const | `package` | `err(new NotFound({ id }))` at that key's position in the returned array |  |
| `failCause` | const | `not-needed` | `throw new Error("loader bug")` inside the loader: a defect for every waiter (DL-27) | No Cause |
| `succeed` | const | `package` | `ok(row)` at that key's position in the returned array |  |
| `Entry` | interface | `not-needed` | Nothing to write; the loader sees keys, not pending-entry records | Internal bookkeeping of `batch` |
| `makeEntry` | const | `not-needed` | Nothing to write; tests call the loader directly: `await run(loadUsers(["a", "b"]), fakeDeps)` |  |

## You already have this

A class hierarchy for describing a function call you have not made yet. DataLoader calls it "a key".

**The concept is gone; write this instead** (`not-needed`, 13)

- `Request.Request` → No request object: `getUser(id)` where `const getUser = batch(loadUsers)`
- `Request.Any` → Nothing to write; a key is any value (`string`, `{ kind, id }`)
- `Request.Variance` → Nothing to write; no phantom variance carriers
- `Request.Constructor` → `(id: string) => getUser(id)`: an ordinary function call
- `Request.RequestPrototype` → Nothing to write; keys are plain values with no prototype
- `Request.isRequest` → Nothing to check; the loader's parameter type says what a key is
- `Request.of` → `getUser("u_1")`; for object keys just write the literal: `getDoc({ tenant, id })`
- `Request.tagged` → `get({ kind: "user", id })` with `type Key = { kind: "user"; id: string } | { kind: "team"; id: string }`
- `Request.Class` → `type UserKey = { id: string }` (a type alias, no class)
- `Request.TaggedClass` → `type UserKey = { kind: "user"; id: string }`
- `Request.failCause` → `throw new Error("loader bug")` inside the loader: a defect for every waiter (DL-27)
- `Request.Entry` → Nothing to write; the loader sees keys, not pending-entry records
- `Request.makeEntry` → Nothing to write; tests call the loader directly: `await run(loadUsers(["a", "b"]), fakeDeps)`

## Notes and gaps

- G1 parity row "Request batching → `batch(loader)` (DataLoader semantics)". There is no request object: `const getUser = batch(loadUsers)` gives a function, and `await use(getUser(id))` is the request. Calls made in the same window are collected and handed to the loader once.
- Completion functions disappear because the loader returns its answers instead of imperatively completing entries. Proposed contract (to confirm, Q-C11-02): the loader receives `readonly K[]` and returns an `Op` of one `Result<A, E>` per key in key order; a failed loader op fails every waiter with that error; a throw is a defect for every waiter (DL-27).
- Loaders that serve several kinds of query use a discriminated-union key (`{ kind: "user"; id: string } | { kind: "team"; id: string }`) and a `key` option that turns it into a string for de-duplication.
- Q-C11-02 (open, recorded on RequestResolver): option names of `batch` (`key`, `maxBatch`, `windowMs`) and the per-key result contract.
- Sketch (example only): `const getUser = batch((ids: readonly string[]) => op<{ errors: DbError; deps: { db: Db } }>('getUser')(async ({ deps, signal }) => { const rows = await deps.db.usersByIds(ids, signal); return ids.map((id) => (rows.has(id) ? ok(rows.get(id)!) : err(new NotFound({ id })))); }));`

---
<!-- file: api/packages/effect/RequestResolver.md -->

# packages/effect/RequestResolver → better-effect

Upstream purpose: The executor side of request batching: a resolver receives the requests collected in a window and completes them, with constructors from plain or effectful functions, batch-window and batch-size controls, grouping, racing, tracing and caching wrappers, and a persisted variant.

Module disposition: package → `@better-effect/cache` `batch(loader, options)`; caching by wrapping with `memo`; tracing with `traced`

Package fate: see package summary

## Exports (21)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `RequestResolver` | interface | `package` | The loader passed to `batch`: `(keys: readonly K[], signal: AbortSignal) => Promise<Result<A, E>[]>`; an op-shaped loader is wrapped inside `wire`: `(keys, signal) => run(load(keys), deps, { signal })` (S-cache-15, S-cache-17, ⚑ D-49) | A function type, no resolver object |
| `RequestResolver` | namespace | `not-needed` | Nothing to write; the loader's type is its signature |  |
| `isRequestResolver` | const | `not-needed` | `typeof loader === "function"` |  |
| `makeWith` | const | `package` | `batch(loader, { key: (k) => k.id, maxBatch: 100, windowMs: 5 })` | Option names: Q-C11-02 |
| `make` | const | `package` | `batch(loader)` |  |
| `makeGrouped` | const | `package` | `batch((keys, signal) => run(all(Object.entries(Object.groupBy(keys, (k) => k.tenant)).map(([t, ks]) => loadTenant(t, ks!))), deps, { signal }))`, then flatten back into key order | Grouping is `Object.groupBy` inside the loader |
| `fromFunction` | const | `package` | `batch(async (ids: readonly string[]) => ids.map((id) => ok(lookup(id))))` |  |
| `fromFunctionBatched` | const | `package` | `batch(async (ids: readonly string[]) => lookupMany(ids).map(ok))` |  |
| `fromEffect` | const | `package` | `batch((ids: readonly string[], signal) => run(allSettled(ids.map(loadOne), { concurrency: 8 }), deps, { signal }))` | One op per key; `allSettled` is the existing proposal |
| `fromEffectTagged` | const | `package` | `batch((keys: readonly Key[]) => …)` with `Object.groupBy(keys, (k) => k.kind)` and a `switch (kind)` per group | Discriminated-union keys |
| `setDelayEffect` | const | `open` | Q-C11-02: custom batch scheduling beyond `windowMs`? Today: `batch(loader, { windowMs: 5 })` | DataLoader has `batchScheduleFn` for this |
| `setDelay` | const | `package` | `batch(loader, { windowMs: 10 })` |  |
| `around` | const | `platform` | `batch((ids) => op()(async ({ use }) => { const t0 = performance.now(); try { return await use(load(ids)); } finally { record(performance.now() - t0); } }))` | `try` / `finally` or `await using` inside the loader |
| `never` | const | `not-needed` | Test-only: a loader that waits for abort: `airlock({ classify })((signal) => new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason))))`; or `Promise.withResolvers()` |  |
| `batchN` | const | `package` | `batch(loader, { maxBatch: 50 })` |  |
| `grouped` | const | `package` | `Object.groupBy(keys, (k) => k.region)` inside the loader, one call per group |  |
| `race` | const | `core` | `batch((ids, signal) => run(race([fromPrimary(ids), fromReplica(ids)]), deps, { signal }))` | Core `race`; the loser is aborted through its signal |
| `withSpan` | const | `package` | `batch((ids, signal) => run(traced("users.batch", loadUsers(ids)), deps, { signal }))` | `@better-effect/otel`; set `span.setAttribute("batch.size", ids.length)` in the loader |
| `asCache` | const | `package` | `const getUser = memo(batch(loadUsers), { key: (id: string) => id, ttl: () => 60_000, capacity: 1_000 })` | `@better-effect/cache` `memo` around the batched function |
| `withCache` | const | `package` | `memo(batch(loadUsers), { key: (id: string) => id, ttl: () => Infinity, capacity: 1_000 })` |  |
| `persisted` | const | `open` | Q-C11-03: does `memo` take a `store` port for a persistent backing? Today: read-through by hand in the loader: `const hit = await deps.kv.get(id); if (hit) return ok(JSON.parse(hit))` | Persistence layer undecided |

## You already have this

Twenty-one ways to build the function DataLoader takes as its one constructor argument.

**The concept is gone; write this instead** (`not-needed`, 3)

- `RequestResolver.RequestResolver` (namespace) → Nothing to write; the loader's type is its signature
- `RequestResolver.isRequestResolver` → `typeof loader === "function"`
- `RequestResolver.never` → Test-only: a loader that waits for abort: `airlock({ classify })((signal) => new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason))))`; or `Promise.withResolvers()`

**The platform already does it** (`platform`, 1)

- `RequestResolver.around` → `batch((ids) => op()(async ({ use }) => { const t0 = performance.now(); try { return await use(load(ids)); } finally { record(performance.now() - t0); } }))`

## Notes and gaps

- A resolver is the loader function passed to `batch`. Wrappers that upstream expresses as resolver combinators are ordinary code around or inside that function: `Object.groupBy` for grouping, `race` from `@better-effect/core` for hedging, `traced` from `@better-effect/otel` for spans, `memo` from `@better-effect/cache` for caching.
- Q-C11-02 (open): pin the `batch` options and contract. Proposed: `batch(loader, { key?: (k) => string, maxBatch?: number, windowMs?: number })`. `windowMs` defaults to 0 (collect within the current tick, as DataLoader does); the loader returns one `Result` per key in key order. Open sub-question: is a custom scheduling function (upstream `setDelayEffect`, DataLoader `batchScheduleFn`) needed, or is `windowMs` enough?
- Q-C11-03 (open): persistent backing store for `memo` (upstream `persisted`): does `memo` accept a `store` port (`get` / `set` / `delete` with TTL, in the style of a KV binding or Keyv), or is persistence always written by hand in the loader? Related to Q-C08-09 (memo introspection).
- Batching and caching compose in a fixed order: `memo(batch(loader))` caches per key and batches the misses.

---
<!-- file: api/packages/effect/Resource.md -->

# packages/effect/Resource → better-effect

Upstream purpose: A value that is acquired once, cached, and can be refreshed on demand or automatically on a schedule; readers always get the latest successfully or unsuccessfully acquired result.

Module disposition: new-in-be → `@better-effect/wire` `lazy()` handle with `refresh()` (proposal N-C09-05); automatic refresh via `repeat` from `@better-effect/schedule`

Package fate: see package summary

## Exports (6)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Resource` | interface | `new-in-be` | The handle returned by `lazy(factory)` from `@better-effect/wire` (N-C09-05) |  |
| `isResource` | const | `not-needed` | Nothing to check; the handle is a function you created: `typeof flags === "function"` |  |
| `manual` | const | `new-in-be` | `const flags = lazy(() => fetchFlags())` | N-C09-05; built on first call |
| `auto` | const | `new-in-be` | `const flags = lazy(() => fetchFlags()); s.spawn(repeat(airlock({ classify })(() => flags.refresh()), { delay: 60_000 }))` | N-C09-05 plus `repeat` from `@better-effect/schedule` in the application scope |
| `get` | const | `new-in-be` | `const current = await flags()` | N-C09-05; keeps last good value |
| `refresh` | const | `new-in-be` | `await flags.refresh()` | N-C09-05 |

## You already have this

Six exports for "load it once, reload it sometimes". The lazy handle already had to learn that trick.

**The concept is gone; write this instead** (`not-needed`, 1)

- `Resource.isResource` → Nothing to check; the handle is a function you created: `typeof flags === "function"`

## Notes and gaps

- Reuses N-C09-05: `lazy(factory)` returns a callable handle; `await handle()` gives the current value, `await handle.refresh()` rebuilds now and swaps on success, keeping the old value if the rebuild fails.
- Behaviour difference to note for the codemod: upstream stores the failed acquisition and serves that failure to readers until the next refresh. The lazy handle keeps the last good value (B-05: a failed build is never cached). This is deliberate.
- Not to be confused with `resource(acquire, release)` in `@better-effect/core`, which turns an acquire/release pair into an `AsyncDisposable`.
- Automatic refresh needs somewhere to run. In a server, spawn it in the application scope; in Lambda or Workers there is no background time, so refresh on demand (`ttl`-style check on read) instead.
- Sketch (example only): `const flags = lazy(() => fetchFlags()); await scope(async (s) => { s.spawn(repeat(airlock({ classify })(() => flags.refresh()), { delay: 60_000 })); await serve(); }, { onExit: 'abort' });`

---
<!-- file: api/packages/effect/Result.md -->

# packages/effect/Result → better-effect

Upstream purpose: A synchronous success-or-failure value with constructors, guards, mappers, extractors, combinators over several results, a generator-based do-notation and conversions from nullable values, Option and throwing code.

Module disposition: core → `Result<A, E>`, `ok`, `err` in `@better-effect/core`; everything else is `if (r.kind === 'ok')` and ordinary expressions

Package fate: see package summary

## Exports (48)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Result` | type | `core` | `Result<A, E>` from `@better-effect/core` |  |
| `Failure` | interface | `core` | `{ ok: false; error: E }` (the failure branch of `Result`); narrow with `if (r.kind !== 'ok')` | Can be named `Extract<Result<A, E>, { ok: false }>` |
| `ResultIterator` | interface | `not-needed` | Nothing to write; results are not iterable and there is no `yield*` protocol (DL-02) |  |
| `Success` | interface | `core` | `{ ok: true; value: A }` (the success branch of `Result`); narrow with `if (r.kind === 'ok')` |  |
| `ResultUnify` | interface | `not-needed` | Nothing to write; a union of two `Result` types is an ordinary TS union |  |
| `ResultUnifyIgnore` | interface | `not-needed` | Nothing to write; a union of two `Result` types is an ordinary TS union |  |
| `ResultTypeLambda` | interface | `not-needed` | Nothing to write; no HKT encoding (CC-09) |  |
| `Result` | namespace | `not-needed` | `type ValueOfResult<R> = R extends { ok: true; value: infer A } ? A : never` if you need to pull a type out | Type-level helpers |
| `succeed` | const | `core` | `ok(value)` |  |
| `fail` | const | `core` | `err(error)` |  |
| `void` | re-export | `core` | `ok(undefined)` |  |
| `failVoid` | const | `core` | `err(undefined)` |  |
| `fromNullishOr` | const | `platform` | `x != null ? ok(x) : err(new Missing())` |  |
| `fromOption` | const | `platform` | `x !== undefined ? ok(x) : err(new Missing())` | No Option; absent is `undefined` |
| `try` | re-export | `platform` | `try { return ok(JSON.parse(text)); } catch (cause) { return err(new BadJson({ cause })); }`; async: `airlock({ classify: mapError })(f)` from `@better-effect/core` |  |
| `isResult` | const | `platform` | `typeof r === "object" && r !== null && "ok" in r` |  |
| `isFailure` | const | `platform` | `r.kind !== 'ok'` |  |
| `isSuccess` | const | `platform` | `r.kind === 'ok'` |  |
| `getSuccess` | const | `platform` | `r.kind === 'ok' ? r.value : undefined` |  |
| `getFailure` | const | `platform` | `r.kind === 'ok' ? undefined : r.error` |  |
| `makeEquivalence` | const | `not-needed` | `(a, b) => a.kind === b.kind && (a.kind === 'ok' ? sameValue(a.value, b.value) : sameError(a.error, b.error))` (narrow `b` the same way) | No Equivalence type class |
| `mapBoth` | const | `platform` | `r.kind === 'ok' ? ok(f(r.value)) : err(g(r.error))` |  |
| `mapError` | const | `platform` | `r.kind === 'ok' ? r : err(f(r.error))`; on an op: `mapError(op, f)` from `@better-effect/core` |  |
| `map` | const | `platform` | `r.kind === 'ok' ? ok(f(r.value)) : r`; on an op: `map(op, f)` from `@better-effect/core` |  |
| `match` | const | `platform` | `r.kind === 'ok' ? onOk(r.value) : onError(r.error)` |  |
| `liftPredicate` | const | `platform` | `const check = (x: number) => (x > 0 ? ok(x) : err(new NotPositive({ x })))` |  |
| `filterOrFail` | const | `platform` | `r.kind === 'ok' && !pred(r.value) ? err(new Rejected({ value: r.value })) : r` |  |
| `merge` | const | `platform` | `r.kind === 'ok' ? r.value : r.error` |  |
| `getOrElse` | const | `platform` | `r.kind === 'ok' ? r.value : fallback(r.error)` |  |
| `getOrNull` | const | `platform` | `r.kind === 'ok' ? r.value : null` |  |
| `getOrUndefined` | const | `platform` | `r.kind === 'ok' ? r.value : undefined` |  |
| `getOrThrowWith` | const | `platform` | `if (r.kind !== 'ok') throw toError(r.error); const value = r.value;` |  |
| `getOrThrow` | const | `core` | `const r = await run(op, deps)` for an op (throws `E`); for a value: `unwrap(r)` |  |
| `orElse` | const | `platform` | `r.kind === 'ok' ? r : alternative(r.error)`; on an op: `orElse(op, f)` from `@better-effect/core` |  |
| `flatMap` | const | `platform` | `r.kind === 'ok' ? next(r.value) : r` | The name is banned in the public API (CC-08); the expression is not |
| `andThen` | const | `platform` | `r.kind === 'ok' ? next(r.value) : r` |  |
| `all` | const | `platform` | `const bad = rs.find((r) => r.kind !== 'ok'); return bad ?? ok(rs.map((r) => (r as { value: A }).value));` | For ops: `all([...])` or `allSettled([...])` |
| `flip` | const | `platform` | `r.kind === 'ok' ? err(r.value) : ok(r.error)` |  |
| `gen` | const | `not-needed` | Plain statements with early return: `const a = parse(x); if (a.kind !== 'ok') return a; const b = check(a.value); if (b.kind !== 'ok') return b; return ok(build(a.value, b.value));` | No generator do-notation (DL-02) |
| `Do` | const | `not-needed` | `const a = …; const b = …;` (variables) | Do-notation is what `const` already does |
| `bind` | const | `not-needed` | `const b = step(a); if (b.kind !== 'ok') return b;` |  |
| `bindTo` | const | `not-needed` | `const user = r.value;` |  |
| `let` | re-export | `not-needed` | `const total = a.value + b.value;` |  |
| `transposeOption` | const | `not-needed` | `r === undefined ? ok(undefined) : r` | No Option; an optional result is `Result \| undefined` |
| `transposeMapOption` | const | `not-needed` | `x === undefined ? ok(undefined) : f(x)` |  |
| `succeedNone` | const | `core` | `ok(undefined)` |  |
| `succeedSome` | const | `core` | `ok(value)` |  |
| `tap` | const | `platform` | `if (r.kind === 'ok') log(r.value);`; on an op: `tap(op, f)` from `@better-effect/core` |  |

## You already have this

A two-case union with forty-eight exports. Most of them are spelled `r.kind === 'ok' ? … : …` in the original TypeScript.

**The concept is gone; write this instead** (`not-needed`, 13)

- `Result.ResultIterator` → Nothing to write; results are not iterable and there is no `yield*` protocol (DL-02)
- `Result.ResultUnify` → Nothing to write; a union of two `Result` types is an ordinary TS union
- `Result.ResultUnifyIgnore` → Nothing to write; a union of two `Result` types is an ordinary TS union
- `Result.ResultTypeLambda` → Nothing to write; no HKT encoding (CC-09)
- `Result.Result` (namespace) → `type ValueOfResult<R> = R extends { ok: true; value: infer A } ? A : never` if you need to pull a type out
- `Result.makeEquivalence` → `(a, b) => a.kind === b.kind && (a.kind === 'ok' ? sameValue(a.value, b.value) : sameError(a.error, b.error))` (narrow `b` the same way)
- `Result.gen` → Plain statements with early return: `const a = parse(x); if (a.kind !== 'ok') return a; const b = check(a.value); if (b.kind !== 'ok') return b; return ok(build(a.value, b.value));`
- `Result.Do` → `const a = …; const b = …;` (variables)
- `Result.bind` → `const b = step(a); if (b.kind !== 'ok') return b;`
- `Result.bindTo` → `const user = r.value;`
- `Result.let` → `const total = a.value + b.value;`
- `Result.transposeOption` → `r === undefined ? ok(undefined) : r`
- `Result.transposeMapOption` → `x === undefined ? ok(undefined) : f(x)`

**The platform already does it** (`platform`, 25)

- `Result.fromNullishOr` → `x != null ? ok(x) : err(new Missing())`
- `Result.fromOption` → `x !== undefined ? ok(x) : err(new Missing())`
- `Result.try` → `try { return ok(JSON.parse(text)); } catch (cause) { return err(new BadJson({ cause })); }`; async: `airlock({ classify: mapError })(f)` from `@better-effect/core`
- `Result.isResult` → `typeof r === "object" && r !== null && "ok" in r`
- `Result.isFailure` → `r.kind !== 'ok'`
- `Result.isSuccess` → `r.kind === 'ok'`
- `Result.getSuccess` → `r.kind === 'ok' ? r.value : undefined`
- `Result.getFailure` → `r.kind === 'ok' ? undefined : r.error`
- `Result.mapBoth` → `r.kind === 'ok' ? ok(f(r.value)) : err(g(r.error))`
- `Result.mapError` → `r.kind === 'ok' ? r : err(f(r.error))`; on an op: `mapError(op, f)` from `@better-effect/core`
- `Result.map` → `r.kind === 'ok' ? ok(f(r.value)) : r`; on an op: `map(op, f)` from `@better-effect/core`
- `Result.match` → `r.kind === 'ok' ? onOk(r.value) : onError(r.error)`
- `Result.liftPredicate` → `const check = (x: number) => (x > 0 ? ok(x) : err(new NotPositive({ x })))`
- `Result.filterOrFail` → `r.kind === 'ok' && !pred(r.value) ? err(new Rejected({ value: r.value })) : r`
- `Result.merge` → `r.kind === 'ok' ? r.value : r.error`
- `Result.getOrElse` → `r.kind === 'ok' ? r.value : fallback(r.error)`
- `Result.getOrNull` → `r.kind === 'ok' ? r.value : null`
- `Result.getOrUndefined` → `r.kind === 'ok' ? r.value : undefined`
- `Result.getOrThrowWith` → `if (r.kind !== 'ok') throw toError(r.error); const value = r.value;`
- `Result.orElse` → `r.kind === 'ok' ? r : alternative(r.error)`; on an op: `orElse(op, f)` from `@better-effect/core`
- `Result.flatMap` → `r.kind === 'ok' ? next(r.value) : r`
- `Result.andThen` → `r.kind === 'ok' ? next(r.value) : r`
- `Result.all` → `const bad = rs.find((r) => r.kind !== 'ok'); return bad ?? ok(rs.map((r) => (r as { value: A }).value));`
- `Result.flip` → `r.kind === 'ok' ? err(r.value) : ok(r.error)`
- `Result.tap` → `if (r.kind === 'ok') log(r.value);`; on an op: `tap(op, f)` from `@better-effect/core`

## Use these instead

A full combinator kit for a two-branch union. The ternary operator is still in the language.

- Nothing to install: a discriminated union and control-flow narrowing: `if (r.kind !== 'ok') return r;`
- [neverthrow](https://www.npmjs.com/package/neverthrow): a standalone `Result` with chaining helpers. Fits because: optional, for code that wants a `Result` without `@better-effect/core`; plain data, no runtime, MIT.

## Notes and gaps

- `Result<A, E>` is `{ ok: true; value: A } | { ok: false; error: E }` (prototype `core.ts`, G2 5.2), built with `ok(value)` and `err(error)`. It is plain data, so TypeScript narrowing does the job of the guards, mappers and extractors.
- No do-notation and no generator protocol (DL-02): inside an op, `await use(sub)` unwraps a sub-op; in plain code, `if (r.kind !== 'ok') return r;` is the early exit.
- `flatMap` is banned vocabulary (CC-08) and not needed: `r.kind === 'ok' ? next(r.value) : r`.
- Combining many: `all` over results is a `find` for the first failure; collecting every failure is `rs.filter((r) => r.kind !== 'ok')`. For ops, use `all` (stop at first failure) or the proposed `allSettled` (one `Result` per input).
- Open detail carried from C08 (Q-C08-02): whether core exports an `attempt(op)` that returns the `Result` without short-circuiting, next to `settle(op)`.

---
<!-- file: api/packages/effect/Runtime.md -->

# packages/effect/Runtime → better-effect

Upstream purpose: Support for program entry points: building a platform `runMain` that runs the main effect, listens for termination signals, maps the outcome to a process exit code through a teardown function, and lets errors carry their own exit code or a "already reported" marker.

Module disposition: new-in-be → the process-main recipe (`airlocks/main.ts`) `runMain(op, deps, { exitCode? })` (proposal recorded in the page batches; reused here)

Package fate: see package summary

## Exports (10)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Teardown` | interface | `new-in-be` | The `exitCode` option of `runMain`: `(outcome) => number \| undefined` | Existing `runMain` proposal; `outcome` is the `settle` shape |
| `InterruptExitCode` | class | `new-in-be` | `runMain(main, deps, { exitCode: (o) => (o.kind === "aborted" ? 130 : undefined) })` | An option, not a service |
| `defaultTeardown` | const | `new-in-be` | Default of `runMain`: 0 ok, 1 failure/defect, 128 + signal number when aborted by a signal | Existing `runMain` proposal |
| `makeRunMain` | const | `not-needed` | Without the recipe: `const c = new AbortController(); process.once("SIGTERM", () => c.abort()); process.exitCode = (await run(main, deps, { signal: c.signal })).kind === 'ok' ? 0 : 1;` | One `runMain` per platform adapter; no factory of runMains |
| `errorExitCode` | type | `open` | Q-C11-04: can a `Tagged` error carry an exit code? Today: `exitCode: (o) => (o.kind === "failure" ? codes[o.error.name] : undefined)` | Same family as Q-C09-02 |
| `errorExitCode` | const | `open` | Q-C11-04. Today: `const codes = { ConfigInvalid: 78, NotFound: 2 } as const` | Same |
| `getErrorExitCode` | const | `open` | Q-C11-04. Today: `codes[o.error.name] ?? 1` | Would be internal to `runMain` |
| `errorReported` | type | `open` | Q-C11-04: "already printed" marker on errors? Today: print in one place only, the `runMain` default reporter, or pass `{ report: false }` and print yourself | Avoids double printing |
| `errorReported` | const | `open` | Q-C11-04. Today: `await runMain(main, deps, { report: false })` after logging the failure yourself | Same |
| `getErrorReported` | const | `open` | Q-C11-04. Today: no check; one reporter owns printing | Would be internal to `runMain` |

## You already have this

Half of every `main()` is signal handling and exit codes, and everyone writes it slightly wrong. That part earns its thirty lines.

**The concept is gone; write this instead** (`not-needed`, 1)

- `Runtime.makeRunMain` → Without the recipe: `const c = new AbortController(); process.once("SIGTERM", () => c.abort()); process.exitCode = (await run(main, deps, { signal: c.signal })).kind === 'ok' ? 0 : 1;`

## Notes and gaps

- Reuses the existing proposal: `runMain(op, deps, { exitCode? })` in the process-main recipe (`airlocks/main.ts`). It links SIGINT/SIGTERM to an `AbortController`, awaits disposal, sets `process.exitCode` from the outcome and prints a defect once.
- There is no runtime object (DL-01); what upstream calls a runtime is `run(op, deps, { signal, clock })`. This module only covers the process-entry part.
- Proposed default exit codes (to confirm with the open item already recorded for `runMain` options): 0 for ok, 1 for failure or defect, 130 for SIGINT and 143 for SIGTERM (128 + signal number), overridable with `exitCode: (outcome) => number` where `outcome` is the `settle` shape (`kind`: ok, failure, defect, aborted).
- Q-C11-04 (open): should a `Tagged` error be able to carry process-level metadata that `runMain` reads (an exit code; an "already printed" flag), or is the `exitCode` callback mapping `name` to a code the only way? Same family as Q-C09-02 (errors carrying telemetry metadata); decide both together.
- Other runtimes: Bun and Deno expose the same `process` API, so the same recipe works. Workers and Lambda have no `main`; their recipes own the entry point.
- Sketch (example only): `await runMain(main, await getDeps(), { exitCode: (o) => (o.kind === "failure" && o.error.name === "ConfigInvalid" ? 78 : undefined) });`

---
<!-- file: api/packages/effect/Schedule.md -->

# packages/effect/Schedule → better-effect

Upstream purpose: Composable recurrence policies for retrying and repeating: each schedule decides, from attempt count, elapsed time and the last input, whether to continue and how long to wait. Includes built-in policies (fixed, spaced, exponential, fibonacci, cron, windowed), limits (count, elapsed time, predicate), jitter, and combinators (min, max, concat, map, tap).

Module disposition: package → `@better-effect/schedule`: `retry` / `repeat` options (`times`, `delay`, `policy`, `retryIf`, `retryOnError`) and policies as plain functions (`exponential`, `jitter`, `maxElapsed`)

Package fate: see package summary

## Exports (40)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Schedule` | interface | `package` | `Policy` from `@better-effect/schedule`: `(info: { attempt; elapsed; error?; value? }) => number \| undefined` | Policy-as-function proposal (page batch) |
| `InputMetadata` | interface | `package` | The `info` argument of a policy: `{ attempt, elapsed, error?, value? }` |  |
| `Metadata` | interface | `package` | The same `info` argument; there is no separate output value |  |
| `CurrentMetadata` | const | `not-needed` | `retry(op, { onAttempt: ({ kind, attempt }) => log.debug({ kind, attempt }) })` | No ambient reference; attempt info is passed to callbacks (N-C09-01) |
| `Schedule` | namespace | `not-needed` | Nothing to write; `Policy` is one function type |  |
| `Output` | type | `not-needed` | Nothing to write; a policy returns `number \| undefined` |  |
| `Input` | type | `not-needed` | Nothing to write; the input is `info.error` / `info.value`, typed by `retry`'s op |  |
| `Error` | type | `not-needed` | Nothing to write; a policy is synchronous and cannot fail |  |
| `Env` | type | `not-needed` | Nothing to write; a policy has no deps (close over what it needs) |  |
| `isSchedule` | const | `platform` | `typeof policy === "function"` |  |
| `fromStep` | const | `package` | `const policy: Policy = ({ attempt }) => (attempt <= 5 ? attempt * 200 : undefined)` | A policy is already the step function |
| `fromStepWithMetadata` | const | `package` | `const policy: Policy = ({ attempt, elapsed }) => (elapsed < 30_000 ? 2 ** (attempt - 1) * 100 : undefined)` |  |
| `toStep` | const | `platform` | `const delay = policy({ attempt, elapsed })` | Call the function |
| `toStepWithMetadata` | const | `platform` | `const delay = policy({ attempt, elapsed, error })` |  |
| `toStepWithSleep` | const | `platform` | `const d = policy({ attempt, elapsed }); if (d === undefined) break; await sleep(d);` | Ambient `sleep` from the op context (CC-04) |
| `addDelay` | const | `platform` | `(i) => { const d = base(i); return d === undefined ? d : d + extra(i); }` |  |
| `concat` | const | `platform` | `(i) => (i.attempt <= 3 ? 100 : i.attempt <= 6 ? 5_000 : undefined)` | Phases by attempt number |
| `concatResult` | const | `platform` | `(i) => (i.attempt <= 3 ? 100 : i.attempt <= 6 ? 5_000 : undefined)` | Same; there is no output to combine |
| `max` | const | `platform` | `(i) => { const a = p(i), b = q(i); return a === undefined \|\| b === undefined ? undefined : Math.max(a, b); }` | Continue while both continue; longer delay |
| `cron` | const | `open` | Q-C08-08: cron policy in `@better-effect/schedule`, or library + platform scheduler? Today: `new Cron("0 3 * * *", () => run(job, deps))` with a cron library | Existing question |
| `duration` | const | `package` | `retry(op, { times: 1, delay: 500 })` |  |
| `during` | const | `package` | `repeat(op, { policy: maxElapsed(() => 0, 10_000) })` | Recur for a time window |
| `min` | const | `platform` | `(i) => { const a = p(i), b = q(i); return a === undefined ? b : b === undefined ? a : Math.min(a, b); }` | Continue while either continues; shorter delay |
| `exponential` | const | `package` | `retry(op, { times: 5, policy: exponential({ base: 100, factor: 2 }) })` | G2 RT-03; `max: 5` in older snippets meant a count: the count is `times`, the cap on one delay is `maxDelay` in ms (Q-API-schedule-02) |
| `fibonacci` | const | `platform` | `const fib: Policy = ({ attempt }) => { let a = 1, b = 1; for (let n = 1; n < attempt; n++) [a, b] = [b, a + b]; return a * 100; }` combined with `times` | No built-in; five lines if you want it |
| `fixed` | const | `platform` | `(i) => interval - (i.elapsed % interval)` | Fixed-rate ticks aligned to the start |
| `map` | const | `not-needed` | `retry(op, { onAttempt: (e) => metrics.record(e) })` | Policies have no output to map; observe with `onAttempt` |
| `modifyDelay` | const | `platform` | `(i) => { const d = base(i); return d === undefined ? d : Math.min(d, 10_000); }` |  |
| `jittered` | const | `package` | `jitter(exponential({ base: 100 }))`; jitter is on by default (PT-20) |  |
| `passthrough` | const | `not-needed` | Nothing to write; the value or error is already in `info.value` / `info.error` |  |
| `recurs` | const | `package` | `retry(op, { times: 3 })` |  |
| `spaced` | const | `package` | `retry(op, { times: 3, delay: 250 })` / `repeat(op, { delay: 5_000 })` | Fixed delay is opt-in (R3) |
| `tap` | const | `package` | `retry(op, { onAttempt: (e) => log.warn(e) })` | `onAttempt` (N-C09-01) |
| `upTo` | const | `package` | `maxElapsed(exponential({ base: 100 }), 30_000)` |  |
| `while` | re-export | `package` | `retry(op, { retryIf: (value) => value.status >= 502, retryOnError: "Throttled" })`; inside a policy: `(i) => (cond(i) ? 200 : undefined)` | B-01: value-based retry |
| `windowed` | const | `platform` | `(i) => interval - (i.elapsed % interval)` | Sleep to the next window boundary |
| `forever` | const | `package` | `repeat(poll, { delay: 5_000 })` (ends when the signal aborts) | `retry` has no unbounded form (CC-06) |
| `once` | const | `package` | `retry(op, { times: 1 })` |  |
| `identity` | re-export | `not-needed` | Nothing to write; `info.value` is the input |  |
| `setInputType` | const | `open` | Q-P03-06 (generic `Policy<E, A>`). If yes: nothing to write, `info.value` / `info.error` are typed by the op given to `retry`. If no: `(info.error as RateLimited).retryAfterMs` inside the policy | R-B: the not-needed answer assumed Q-P03-06 = yes |

## You already have this

A four-parameter algebra of time. In practice: "wait a bit longer each time, give up after five".

**The concept is gone; write this instead** (`not-needed`, 10)

- `Schedule.CurrentMetadata` → `retry(op, { onAttempt: ({ kind, attempt }) => log.debug({ kind, attempt }) })`
- `Schedule.Schedule` (namespace) → Nothing to write; `Policy` is one function type
- `Schedule.Output` → Nothing to write; a policy returns `number | undefined`
- `Schedule.Input` → Nothing to write; the input is `info.error` / `info.value`, typed by `retry`'s op
- `Schedule.Error` → Nothing to write; a policy is synchronous and cannot fail
- `Schedule.Env` → Nothing to write; a policy has no deps (close over what it needs)
- `Schedule.map` → `retry(op, { onAttempt: (e) => metrics.record(e) })`
- `Schedule.passthrough` → Nothing to write; the value or error is already in `info.value` / `info.error`
- `Schedule.identity` → Nothing to write; `info.value` is the input
- `Schedule.setInputType` → Q-P03-06 (generic `Policy<E, A>`). If yes: nothing to write, `info.value` / `info.error` are typed by the op given to `retry`. If no: `(info.error as RateLimited).retryAfterMs` inside the policy

**The platform already does it** (`platform`, 13)

- `Schedule.isSchedule` → `typeof policy === "function"`
- `Schedule.toStep` → `const delay = policy({ attempt, elapsed })`
- `Schedule.toStepWithMetadata` → `const delay = policy({ attempt, elapsed, error })`
- `Schedule.toStepWithSleep` → `const d = policy({ attempt, elapsed }); if (d === undefined) break; await sleep(d);`
- `Schedule.addDelay` → `(i) => { const d = base(i); return d === undefined ? d : d + extra(i); }`
- `Schedule.concat` → `(i) => (i.attempt <= 3 ? 100 : i.attempt <= 6 ? 5_000 : undefined)`
- `Schedule.concatResult` → `(i) => (i.attempt <= 3 ? 100 : i.attempt <= 6 ? 5_000 : undefined)`
- `Schedule.max` → `(i) => { const a = p(i), b = q(i); return a === undefined || b === undefined ? undefined : Math.max(a, b); }`
- `Schedule.min` → `(i) => { const a = p(i), b = q(i); return a === undefined ? b : b === undefined ? a : Math.min(a, b); }`
- `Schedule.fibonacci` → `const fib: Policy = ({ attempt }) => { let a = 1, b = 1; for (let n = 1; n < attempt; n++) [a, b] = [b, a + b]; return a * 100; }` combined with `times`
- `Schedule.fixed` → `(i) => interval - (i.elapsed % interval)`
- `Schedule.modifyDelay` → `(i) => { const d = base(i); return d === undefined ? d : Math.min(d, 10_000); }`
- `Schedule.windowed` → `(i) => interval - (i.elapsed % interval)`

## Notes and gaps

- G1 parity row "Schedule, retry, repeat" and gap B-01. The common cases are options: `retry(op, { times: 3, delay: 250 })`, `retry(op, { policy: exponential({ base: 100, max: 5 }) })`. The default policy is jittered exponential backoff (PT-20) and every retry is bounded (CC-06).
- Reuses the page-batch proposal that a policy is a plain function: `type Policy = (info: { attempt: number; elapsed: number; error?: unknown; value?: unknown }) => number | undefined` (delay in ms; `undefined` stops). Upstream combinators (`modifyDelay`, `addDelay`, `min`, `max`, `concat`, `while`) are then ordinary expressions inside such a function, with no extra exports.
- Detail to pin (not a new question; belongs to that proposal): whether `jitter` and `maxElapsed` wrap a policy (`jitter(exponential({ base: 100 }))`, used in the rows below) or are options next to it (`{ policy, jitter: true, maxElapsed: 30_000 }`).
- A schedule's output value and input type have no counterpart: a policy only returns a delay. Observing attempts is the `onAttempt` callback (N-C09-01, shared by `retry` and `fallback`), and RT-03 gives one OTel span per attempt.
- Unbounded: `repeat(op, { delay })` runs until its signal aborts, which is how polling loops end. `retry` has no unbounded form (CC-06).
- Cron stays with Q-C08-08 (cron policy in `@better-effect/schedule`, or a cron library plus the platform scheduler).
- Durations are milliseconds as `number` (Q-C08-06 covers whether other inputs are accepted).

---
<!-- file: api/packages/effect/Scheduler.md -->

# packages/effect/Scheduler → better-effect

Upstream purpose: The task scheduler of the fiber runtime: the interface for queueing fiber work, the default mixed micro/macro-task implementation, and the knobs for how many operations run before yielding.

Module disposition: not-needed → the JavaScript event loop (no own scheduler: DL-01, G2 3.1); the deterministic scheduler lives only in `@better-effect/test`

Package fate: see package summary

## Exports (7)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Scheduler` | interface | `not-needed` | Nothing to write; the event loop runs your `async` functions |  |
| `SchedulerDispatcher` | interface | `not-needed` | Nothing to write; no dispatcher object |  |
| `getDefaultScheduler` | const | `not-needed` | Nothing to write; there is one scheduler and it is the engine's |  |
| `Scheduler` | const | `not-needed` | Production: nothing. Tests: `run(op, deps, { clock: fakeClock() })` from `@better-effect/test` | No scheduler service to replace |
| `MixedScheduler` | class | `platform` | `queueMicrotask(fn)` for "soon", `setTimeout(fn, 0)` / `setImmediate(fn)` for "after I/O" |  |
| `MaxOpsBeforeYield` | const | `platform` | In a long loop: `if (i % 1_000 === 0) await new Promise((r) => setTimeout(r, 0));` or `await scheduler.yield()` | Yielding is explicit |
| `PreventSchedulerYield` | const | `not-needed` | Nothing to write; code between two `await`s is never interrupted |  |

## You already have this

A scheduler on top of the scheduler. The event loop was not consulted.

**The concept is gone; write this instead** (`not-needed`, 5)

- `Scheduler.Scheduler` (interface) → Nothing to write; the event loop runs your `async` functions
- `Scheduler.SchedulerDispatcher` → Nothing to write; no dispatcher object
- `Scheduler.getDefaultScheduler` → Nothing to write; there is one scheduler and it is the engine's
- `Scheduler.Scheduler` (const) → Production: nothing. Tests: `run(op, deps, { clock: fakeClock() })` from `@better-effect/test`
- `Scheduler.PreventSchedulerYield` → Nothing to write; code between two `await`s is never interrupted

**The platform already does it** (`platform`, 2)

- `Scheduler.MixedScheduler` → `queueMicrotask(fn)` for "soon", `setTimeout(fn, 0)` / `setImmediate(fn)` for "after I/O"
- `Scheduler.MaxOpsBeforeYield` → In a long loop: `if (i % 1_000 === 0) await new Promise((r) => setTimeout(r, 0));` or `await scheduler.yield()`

## Use these instead

A user-land scheduler, for when the engine's own one felt too built-in.

- Nothing to install: `queueMicrotask`, `setTimeout`, `setImmediate` (Node), `scheduler.yield()` / `scheduler.postTask()` where available
- [p-queue](https://www.npmjs.com/package/p-queue): priority queue with concurrency and rate limits, when work really needs ordering. Fits because: Promise-based, accepts `AbortSignal`, no runtime of its own, MIT.

## Notes and gaps

- An `Op` is an async function executed by the engine (DL-01), so there is nothing to schedule and nothing to tune. Fairness is cooperative: a long synchronous loop yields by awaiting.
- `@better-effect/test` has a deterministic scheduler together with `fakeClock`; it controls time and timer order in tests and is not a production component.
- Concurrency limits, which upstream users sometimes reach for the scheduler to get, are `all(ops, { concurrency: n })` in `@better-effect/core` or `semaphore` in `@better-effect/sync`.

---
<!-- file: api/packages/effect/Schema.md -->

# packages/effect/Schema → better-effect

Upstream purpose: The upstream data-modelling library: schema constructors for every TypeScript shape, a large catalogue of ready-made schemas (strings, numbers, dates, binary, network addresses, DNS records, crypto keys, HTTP pieces, upstream data types), refinements and checks, transformations and codecs, class-based models, decoding and encoding in several result styles, and derivation of JSON Schema, formatters, equivalences, optics and Standard Schema recipes.

Module disposition: standard → any Standard Schema v1 validator, used through `@better-effect/schema` `decode(schema)` → `(input) => Op<A, ParseError>` (DL-03)

Package fate: see package summary (the Schema family inside `effect`: Schema, SchemaAST, SchemaGetter, SchemaIssue, SchemaParser, SchemaRepresentation, SchemaTransformation → not needed as a library; replaced by Standard Schema plus `@better-effect/schema`)

## Exports (709)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Optionality` | type | `not-needed` | `nick?: string` in the inferred type; `v.optional(S)` in the schema | Type-level flag |
| `Mutability` | type | `not-needed` | `readonly` in your own type alias if you want it | Type-level flag |
| `ConstructorDefault` | type | `not-needed` | `v.optional(S, value)` on the field | Type-level flag |
| `MakeOptions` | interface | `standard` | Validator parse options, e.g. `User.parse(input, { reportInput: false })` | Options belong to the validator |
| `BottomWithoutNew` | interface | `standard` | `StandardSchemaV1<Input, Output>` from `@standard-schema/spec` | The whole type hierarchy collapses into the one spec interface |
| `Bottom` | interface | `standard` | `StandardSchemaV1<Input, Output>` | Same |
| `BottomLazyWithoutNew` | interface | `standard` | `StandardSchemaV1<Input, Output>` | Same |
| `BottomLazy` | interface | `standard` | `StandardSchemaV1<Input, Output>` | Same |
| `declareConstructor` | interface | `not-needed` | Nothing to declare: the type is inferred from what you write, `const boxOf = <T>(item: StandardSchemaV1<unknown, T>) => v.custom<Box<T>>((x) => x instanceof Box)` | Per-combinator interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `declareConstructor` | function | `standard` | `const boxOf = <T>(item: StandardSchemaV1<unknown, T>) => v.custom<Box<T>>((x) => x instanceof Box)` | A generic schema is a function that returns a schema |
| `declare` | interface | `not-needed` | Nothing to declare: the type is inferred from what you write, `v.custom<Money>((x) => x instanceof Money)` | Per-combinator interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `declare` | function | `standard` | `v.custom<Money>((x) => x instanceof Money)` |  |
| `revealBottom` | function | `not-needed` | `type User = v.InferOutput<typeof UserSchema>` | Hover helpers for a deep type hierarchy that does not exist here (CC-09) |
| `annotate` | function | `standard` | `v.pipe(v.string(), v.metadata({ title: "Email", description: "Login address" }))` |  |
| `annotateEncoded` | function | `standard` | `v.pipe(v.string(), v.metadata({ description: "ISO date on the wire" }), v.transform((s) => new Date(s)))` | Put the metadata on the input side before the transform |
| `annotateKey` | function | `standard` | `v.object({ email: v.pipe(v.string(), v.description("Login address")) })` |  |
| `Top` | interface | `standard` | `StandardSchemaV1` (any schema) | Use as a constraint: `<S extends StandardSchemaV1>` |
| `Constraint` | interface | `standard` | `<S extends StandardSchemaV1>(schema: S) => …` | Generic constraint |
| `ConstraintCodec` | interface | `standard` | `<S extends StandardSchemaV1<Wire, Value>>(schema: S) => …` | Generic constraint |
| `ConstraintDecoder` | interface | `standard` | `<S extends StandardSchemaV1<unknown, Value>>(schema: S) => …` | Generic constraint |
| `ConstraintEncoder` | interface | `open` | Q-C08-11: no encoder side in Standard Schema v1. Today: `(value: User) => UserWire` as a plain function type | Encode direction undecided |
| `ConstraintRebuildable` | interface | `not-needed` | Nothing to write; schemas are not rebuilt from an AST | Internal capability marker |
| `Schema` | namespace | `standard` | `v.InferOutput<typeof User>` (output), `v.InferInput<typeof User>` (input); validator-neutral: `StandardSchemaV1.InferOutput<typeof User>` | Type helpers |
| `Schema` | interface | `standard` | `StandardSchemaV1<unknown, User>` | A schema that yields `User` |
| `Codec` | namespace | `standard` | `StandardSchemaV1.InferInput<typeof User>` / `StandardSchemaV1.InferOutput<typeof User>` | Type helpers |
| `Codec` | interface | `standard` | `StandardSchemaV1<UserWire, User>` for the decode side; encode side: Q-C08-11 | Two type parameters: input and output |
| `Decoder` | interface | `standard` | `StandardSchemaV1<unknown, User>`, or after `decode`: `(input: unknown) => Op<User, ParseError>` |  |
| `Encoder` | interface | `open` | Q-C08-11. Today: `type Encode<A, W> = (value: A) => W` | Encode direction undecided |
| `revealCodec` | function | `not-needed` | `type User = v.InferOutput<typeof UserSchema>` | Hover helpers for a deep type hierarchy that does not exist here (CC-09) |
| `Optic` | interface | `not-needed` | `{ ...user, name }` (spread update); no optics (see Optic) | No optics in better-effect |
| `SchemaError` | class | `package` | `recover(decode(User)(input), { ParseError: (e) => badRequest(e.issues) })` | `ParseError` from `@better-effect/schema`: a `Tagged` error carrying the Standard Schema issues |
| `isSchemaError` | function | `package` | `r.error.name === "ParseError"` (after `if (r.kind !== 'ok')`) | A tag check, like every other error (CC-01) |
| `toStandardSchemaV1` | function | `not-needed` | `User` (nothing to convert) | Already a Standard Schema: pass the validator schema itself to `decode` |
| `toStandardJSONSchemaV1` | function | `open` | Q-C11-08: should `@better-effect/schema` export a `jsonSchema(schema, { target })` helper over the Standard JSON Schema interface? Today: `User["~standard"].jsonSchema.input({ target: "draft-2020-12" })` | Recipes (OpenAPI, tool definitions) need JSON Schema |
| `is` | const | `standard` | `!("issues" in (await User["~standard"].validate(x)))` | Or the validator's `safeParse(x).success` |
| `asserts` | const | `standard` | `const user = v.parse(User, x)` | The validator's throwing parse narrows by returning the typed value |
| `decodeUnknownEffect` | function | `package` | `await use(decode(User)(input))` | `@better-effect/schema` `decode(schema)` gives `(input) => Op<A, ParseError>`; one function, the input is `unknown` |
| `decodeEffect` | const | `package` | `await use(decode(User)(input))` | `@better-effect/schema` `decode(schema)` gives `(input) => Op<A, ParseError>`; one function, the input is `unknown` |
| `decodeUnknownExit` | function | `package` | `const r = await run(decode(User)(input), {})` (then `if (r.kind !== 'ok') …`) | A `Result<User, ParseError>`; no Exit |
| `decodeExit` | const | `package` | `const r = await run(decode(User)(input), {})` (then `if (r.kind !== 'ok') …`) | A `Result<User, ParseError>`; no Exit |
| `decodeUnknownOption` | const | `package` | `const r = await run(decode(User)(input), {}); const user = r.kind === 'ok' ? r.value : undefined;` | No Option |
| `decodeOption` | const | `package` | `const r = await run(decode(User)(input), {}); const user = r.kind === 'ok' ? r.value : undefined;` | No Option |
| `decodeUnknownResult` | function | `standard` | `const r = await User["~standard"].validate(input)` | The raw Standard Schema result (`{ value }` or `{ issues }`); `await` covers validators that are async |
| `decodeResult` | const | `standard` | `const r = await User["~standard"].validate(input)` | The raw Standard Schema result (`{ value }` or `{ issues }`); `await` covers validators that are async |
| `decodeUnknownPromise` | function | `package` | `const user = unwrap(await run(decode(User)(input), {}))` | Rejects with `ParseError` |
| `decodePromise` | const | `package` | `const user = unwrap(await run(decode(User)(input), {}))` | Rejects with `ParseError` |
| `decodeUnknownSync` | function | `standard` | `const user = v.parse(User, input)` | The validator's own throwing parse, for module top level and scripts; inside ops prefer `decode` |
| `decodeSync` | const | `standard` | `const user = v.parse(User, input)` | The validator's own throwing parse, for module top level and scripts; inside ops prefer `decode` |
| `encodeUnknownEffect` | function | `open` | Q-C08-11: does `@better-effect/schema` define an encode direction? Today, a plain mapper or the validator's codec: `const wire = toWire(user)` | Encode direction undecided (Q-C08-11) |
| `encodeEffect` | const | `open` | Q-C08-11: does `@better-effect/schema` define an encode direction? Today, a plain mapper or the validator's codec: `const wire = toWire(user)` | Encode direction undecided (Q-C08-11) |
| `encodeUnknownExit` | function | `open` | Q-C08-11: does `@better-effect/schema` define an encode direction? Today, a plain mapper or the validator's codec: `const wire = UserCodec.encode(user)` | Encode direction undecided (Q-C08-11) |
| `encodeExit` | const | `open` | Q-C08-11: does `@better-effect/schema` define an encode direction? Today, a plain mapper or the validator's codec: `const wire = UserCodec.encode(user)` | Encode direction undecided (Q-C08-11) |
| `encodeUnknownOption` | const | `open` | Q-C08-11: does `@better-effect/schema` define an encode direction? Today, a plain mapper or the validator's codec: `const wire = UserCodec.encode(user);` | Encode direction undecided (Q-C08-11) |
| `encodeOption` | const | `open` | Q-C08-11: does `@better-effect/schema` define an encode direction? Today, a plain mapper or the validator's codec: `const wire = UserCodec.encode(user);` | Encode direction undecided (Q-C08-11) |
| `encodeUnknownResult` | function | `open` | Q-C08-11: does `@better-effect/schema` define an encode direction? Today, a plain mapper or the validator's codec: `const wire = UserCodec.encode(user)` | Encode direction undecided (Q-C08-11) |
| `encodeResult` | const | `open` | Q-C08-11: does `@better-effect/schema` define an encode direction? Today, a plain mapper or the validator's codec: `const wire = UserCodec.encode(user)` | Encode direction undecided (Q-C08-11) |
| `encodeUnknownPromise` | function | `open` | Q-C08-11: does `@better-effect/schema` define an encode direction? Today, a plain mapper or the validator's codec: `const wire = await UserCodec.encode(user)` | Encode direction undecided (Q-C08-11) |
| `encodePromise` | const | `open` | Q-C08-11: does `@better-effect/schema` define an encode direction? Today, a plain mapper or the validator's codec: `const wire = await UserCodec.encode(user)` | Encode direction undecided (Q-C08-11) |
| `encodeUnknownSync` | function | `open` | Q-C08-11: does `@better-effect/schema` define an encode direction? Today, a plain mapper or the validator's codec: `const wire = UserCodec.encode(user)` | Encode direction undecided (Q-C08-11) |
| `encodeSync` | const | `open` | Q-C08-11: does `@better-effect/schema` define an encode direction? Today, a plain mapper or the validator's codec: `const wire = UserCodec.encode(user)` | Encode direction undecided (Q-C08-11) |
| `make` | const | `not-needed` | `v.string()` (use the validator constructors) | Schemas come from the validator; there is no AST to wrap |
| `isSchema` | function | `standard` | `typeof (x as any)?.["~standard"]?.validate === "function"` | The Standard Schema marker property |
| `optionalKey` | interface | `not-needed` | Nothing to declare: the type is inferred from what you write, `v.object({ nick: v.optional(v.string()) })` | Per-combinator interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `optionalKey` | const | `standard` | `v.object({ nick: v.optional(v.string()) })` |  |
| `requiredKey` | const | `standard` | `v.required(v.object({ nick: v.optional(v.string()) }))` |  |
| `optional` | interface | `not-needed` | Nothing to declare: the type is inferred from what you write, `v.object({ nick: v.optional(v.string()) })` | Per-combinator interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `optional` | const | `standard` | `v.object({ nick: v.optional(v.string()) })` |  |
| `required` | const | `standard` | `v.required(v.object({ nick: v.optional(v.string()) }))` |  |
| `mutableKey` | interface | `not-needed` | Nothing to declare: the type is inferred from what you write, `type Draft = { -readonly [K in keyof User]: User[K] }` | Per-combinator interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `mutableKey` | const | `not-needed` | `type Draft = { -readonly [K in keyof User]: User[K] }` (or just declare the field without `readonly`) | Mutability is type-level only; validators return fresh objects |
| `readonlyKey` | const | `not-needed` | `type Draft = { -readonly [K in keyof User]: User[K] }` (or just declare the field without `readonly`) | Mutability is type-level only; validators return fresh objects |
| `toType` | interface | `not-needed` | Nothing to declare: the type is inferred from what you write, `type User = v.InferOutput<typeof UserSchema>` | Per-combinator interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `toType` | const | `standard` | `type User = v.InferOutput<typeof UserSchema>` | The decoded side is a type, not a second schema |
| `toEncoded` | interface | `not-needed` | Nothing to declare: the type is inferred from what you write, `type UserWire = v.InferInput<typeof UserSchema>` | Per-combinator interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `toEncoded` | const | `standard` | `type UserWire = v.InferInput<typeof UserSchema>` | The wire side is a type, not a second schema |
| `flip` | interface | `open` | Follows the constructor row (same open question). Nothing to declare: the type is inferred from what you write, `{ schema: v.pipe(v.date(), v.transform((d) => d.toISOString())), encode: (s) => new Date(s) }` | Per-combinator interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `flip` | function | `open` | Q-C08-11: does `@better-effect/schema` define an encode direction? Today, a plain mapper or the validator's codec: `{ schema: v.pipe(v.date(), v.transform((d) => d.toISOString())), encode: (s) => new Date(s) }` | Encode direction undecided (Q-C08-11) |
| `Literal` | interface | `not-needed` | Nothing to declare: write `typeof Literal` after `const Literal = v.literal("active")`; the value type is `v.InferOutput<typeof Literal>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `Literal` | function | `standard` | `v.literal("active")` |  |
| `TemplateLiteral` | namespace | `not-needed` | `v.InferOutput<typeof schema>` for the value type of a `TemplateLiteral` schema; field and element types come from indexing it (`User["address"]`) | Namespace of type-level helpers |
| `TemplateLiteral` | interface | `not-needed` | Nothing to declare: write `typeof TemplateLiteral` after `const TemplateLiteral = v.pipe(v.string(), v.regex(/^user_-?\d+(?:\.\d+)?$/))`; the value type is `v.InferOutput<typeof TemplateLiteral>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `TemplateLiteral` | function | `standard` | `v.pipe(v.string(), v.regex(/^user_-?\d+(?:\.\d+)?$/))` | Where the validator lacks it: `v.pipe(v.string(), v.regex(/^user_\d+$/))` plus a template-literal TS type |
| `TemplateLiteralParser` | namespace | `not-needed` | `v.InferOutput<typeof schema>` for the value type of a `TemplateLiteralParser` schema; field and element types come from indexing it (`User["address"]`) | Namespace of type-level helpers |
| `TemplateLiteralParser` | interface | `not-needed` | Nothing to declare: write `typeof TemplateLiteralParser` after `const TemplateLiteralParser = v.pipe(v.string(), v.regex(/^user_(\d+)$/), v.transform((s) => ["user_", Number(s.slice(5))] as const))`; the value type is `v.InferOutput<typeof TemplateLiteralParser>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `TemplateLiteralParser` | function | `standard` | `v.pipe(v.string(), v.regex(/^user_(\d+)$/), v.transform((s) => ["user_", Number(s.slice(5))] as const))` |  |
| `Enum` | interface | `not-needed` | Nothing to declare: write `typeof Enum` after `const Enum = v.enum(Direction)`; the value type is `v.InferOutput<typeof Enum>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `Enum` | function | `standard` | `v.enum(Direction)` | C-09 bans TS `enum` in `@better-effect/*` sources; applications usually prefer `v.picklist(["up", "down"])` |
| `Never` | interface | `not-needed` | Nothing to declare: write `typeof Never` after `const Never = v.never()`; the value type is `v.InferOutput<typeof Never>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `Never` | const | `standard` | `v.never()` |  |
| `Any` | interface | `not-needed` | Nothing to declare: write `typeof Any` after `const Any = v.any()`; the value type is `v.InferOutput<typeof Any>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `Any` | const | `standard` | `v.any()` |  |
| `Unknown` | interface | `not-needed` | Nothing to declare: write `typeof Unknown` after `const Unknown = v.unknown()`; the value type is `v.InferOutput<typeof Unknown>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `Unknown` | const | `standard` | `v.unknown()` |  |
| `Null` | interface | `not-needed` | Nothing to declare: write `typeof Null` after `const Null = v.null()`; the value type is `v.InferOutput<typeof Null>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `Null` | const | `standard` | `v.null()` |  |
| `Undefined` | interface | `not-needed` | Nothing to declare: write `typeof Undefined` after `const Undefined = v.undefined()`; the value type is `v.InferOutput<typeof Undefined>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `Undefined` | const | `standard` | `v.undefined()` |  |
| `String` | interface | `not-needed` | Nothing to declare: write `typeof String` after `const String = v.string()`; the value type is `v.InferOutput<typeof String>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `String` | const | `standard` | `v.string()` |  |
| `StringForLiteralAutocomplete` | interface | `not-needed` | Nothing to declare: write `typeof StringForLiteralAutocomplete` after `const StringForLiteralAutocomplete = v.string() as unknown as StandardSchemaV1<unknown, "asc" \| "desc" \| (string & {})>`; the value type is `v.InferOutput<typeof StringForLiteralAutocomplete>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `StringForLiteralAutocomplete` | const | `standard` | `v.string() as unknown as StandardSchemaV1<unknown, "asc" \| "desc" \| (string & {})>` | The `(string & {})` trick is a plain TS type; no schema support needed |
| `Number` | interface | `not-needed` | Nothing to declare: write `typeof Number` after `const Number = v.number()`; the value type is `v.InferOutput<typeof Number>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `Number` | const | `standard` | `v.number()` |  |
| `Boolean` | interface | `not-needed` | Nothing to declare: write `typeof Boolean` after `const Boolean = v.boolean()`; the value type is `v.InferOutput<typeof Boolean>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `Boolean` | const | `standard` | `v.boolean()` |  |
| `Symbol` | interface | `not-needed` | Nothing to declare: write `typeof Symbol` after `const Symbol = v.symbol()`; the value type is `v.InferOutput<typeof Symbol>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `Symbol` | const | `standard` | `v.symbol()` |  |
| `BigInt` | interface | `not-needed` | Nothing to declare: write `typeof BigInt` after `const BigInt = v.bigint()`; the value type is `v.InferOutput<typeof BigInt>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `BigInt` | const | `standard` | `v.bigint()` |  |
| `Void` | interface | `not-needed` | Nothing to declare: write `typeof Void` after `const Void = v.void()`; the value type is `v.InferOutput<typeof Void>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `Void` | const | `standard` | `v.void()` |  |
| `ObjectKeyword` | interface | `not-needed` | Nothing to declare: write `typeof ObjectKeyword` after `const ObjectKeyword = v.custom<object>((x) => (typeof x === "object" && x !== null) \|\| typeof x === "function")`; the value type is `v.InferOutput<typeof ObjectKeyword>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `ObjectKeyword` | const | `standard` | `v.custom<object>((x) => (typeof x === "object" && x !== null) \|\| typeof x === "function")` |  |
| `UniqueSymbol` | interface | `not-needed` | Nothing to declare: write `typeof UniqueSymbol` after `const UniqueSymbol = v.custom<typeof marker>((x) => x === marker)`; the value type is `v.InferOutput<typeof UniqueSymbol>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `UniqueSymbol` | function | `standard` | `v.custom<typeof marker>((x) => x === marker)` |  |
| `Struct` | namespace | `not-needed` | `v.InferOutput<typeof schema>` for the value type of a `Struct` schema; field and element types come from indexing it (`User["address"]`) | Namespace of type-level helpers |
| `Struct` | interface | `not-needed` | Nothing to declare: write `typeof Struct` after `const Struct = v.object({ id: v.string(), age: v.number() })`; the value type is `v.InferOutput<typeof Struct>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `Struct` | function | `standard` | `v.object({ id: v.string(), age: v.number() })` |  |
| `fieldsAssign` | function | `standard` | `Base.extend({ createdAt: v.date() })` |  |
| `encodeKeys` | interface | `not-needed` | Nothing to declare: the type is inferred from what you write, `v.pipe(v.object({ user_id: v.string() }), v.transform(({ user_id }) => ({ userId: user_id })))` | Per-combinator interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `encodeKeys` | function | `standard` | `v.pipe(v.object({ user_id: v.string() }), v.transform(({ user_id }) => ({ userId: user_id })))` | The reverse direction is part of Q-C08-11 |
| `extendTo` | function | `standard` | `Base.transform((u) => ({ ...u, displayName: u.first + " " + u.last }))` |  |
| `Record` | namespace | `not-needed` | `v.InferOutput<typeof schema>` for the value type of a `Record` schema; field and element types come from indexing it (`User["address"]`) | Namespace of type-level helpers |
| `$Record` | interface | `not-needed` | Nothing to declare: write `typeof Record` after `const Record = v.record(v.string(), v.number())`; the value type is `v.InferOutput<typeof Record>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `Record` | function | `standard` | `v.record(v.string(), v.number())` |  |
| `StructWithRest` | namespace | `not-needed` | `v.InferOutput<typeof schema>` for the value type of a `StructWithRest` schema; field and element types come from indexing it (`User["address"]`) | Namespace of type-level helpers |
| `StructWithRest` | interface | `not-needed` | Nothing to declare: write `typeof StructWithRest` after `const StructWithRest = v.objectWithRest({ id: v.string() }, v.number())`; the value type is `v.InferOutput<typeof StructWithRest>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `StructWithRest` | function | `standard` | `v.objectWithRest({ id: v.string() }, v.number())` |  |
| `Tuple` | namespace | `not-needed` | `v.InferOutput<typeof schema>` for the value type of a `Tuple` schema; field and element types come from indexing it (`User["address"]`) | Namespace of type-level helpers |
| `Tuple` | interface | `not-needed` | Nothing to declare: write `typeof Tuple` after `const Tuple = v.tuple([v.string(), v.number()])`; the value type is `v.InferOutput<typeof Tuple>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `Tuple` | function | `standard` | `v.tuple([v.string(), v.number()])` |  |
| `TupleWithRest` | namespace | `not-needed` | `v.InferOutput<typeof schema>` for the value type of a `TupleWithRest` schema; field and element types come from indexing it (`User["address"]`) | Namespace of type-level helpers |
| `TupleWithRest` | interface | `not-needed` | Nothing to declare: write `typeof TupleWithRest` after `const TupleWithRest = v.tupleWithRest([v.string()], v.number())`; the value type is `v.InferOutput<typeof TupleWithRest>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `TupleWithRest` | function | `standard` | `v.tupleWithRest([v.string()], v.number())` |  |
| `$Array` | interface | `not-needed` | Nothing to declare: write `typeof Array` after `const Array = v.array(v.string())`; the value type is `v.InferOutput<typeof Array>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `Array` | re-export | `standard` | `v.array(v.string())` |  |
| `withArrayLengthConstraints` | function | `standard` | `v.pipe(v.array(v.string()), v.minLength(1), v.maxLength(10))` |  |
| `NonEmptyArray` | interface | `not-needed` | Nothing to declare: write `typeof NonEmptyArray` after `const NonEmptyArray = v.pipe(v.array(v.string()), v.minLength(1))`; the value type is `v.InferOutput<typeof NonEmptyArray>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `NonEmptyArray` | const | `standard` | `v.pipe(v.array(v.string()), v.minLength(1))` |  |
| `ArrayEnsure` | interface | `not-needed` | Nothing to declare: write `typeof ArrayEnsure` after `const ArrayEnsure = v.pipe(v.unknown(), v.transform((x) => (Array.isArray(x) ? x : [x])), v.array(v.string()))`; the value type is `v.InferOutput<typeof ArrayEnsure>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `ArrayEnsure` | function | `standard` | `v.pipe(v.unknown(), v.transform((x) => (Array.isArray(x) ? x : [x])), v.array(v.string()))` |  |
| `UniqueArray` | interface | `not-needed` | Nothing to declare: write `typeof UniqueArray` after `const UniqueArray = v.pipe(v.array(v.string()), v.check((xs) => new Set(xs).size === xs.length, "duplicates"))`; the value type is `v.InferOutput<typeof UniqueArray>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `UniqueArray` | function | `standard` | `v.pipe(v.array(v.string()), v.check((xs) => new Set(xs).size === xs.length, "duplicates"))` |  |
| `mutable` | interface | `not-needed` | Nothing to declare: the type is inferred from what you write, `type Draft = { -readonly [K in keyof User]: User[K] }` | Per-combinator interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `mutable` | const | `not-needed` | `type Draft = { -readonly [K in keyof User]: User[K] }` (or just declare the field without `readonly`) | Mutability is type-level only; validators return fresh objects |
| `Union` | interface | `not-needed` | Nothing to declare: write `typeof Union` after `const Union = v.union([v.string(), v.number()])`; the value type is `v.InferOutput<typeof Union>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `Union` | function | `standard` | `v.union([v.string(), v.number()])` |  |
| `Literals` | interface | `not-needed` | Nothing to declare: write `typeof Literals` after `const Literals = v.picklist(["draft", "active", "closed"])`; the value type is `v.InferOutput<typeof Literals>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `Literals` | function | `standard` | `v.picklist(["draft", "active", "closed"])` |  |
| `NullOr` | interface | `not-needed` | Nothing to declare: write `typeof NullOr` after `const NullOr = v.nullable(v.string())`; the value type is `v.InferOutput<typeof NullOr>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `NullOr` | const | `standard` | `v.nullable(v.string())` |  |
| `UndefinedOr` | interface | `not-needed` | Nothing to declare: write `typeof UndefinedOr` after `const UndefinedOr = v.optional(v.string())`; the value type is `v.InferOutput<typeof UndefinedOr>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `UndefinedOr` | const | `standard` | `v.optional(v.string())` |  |
| `NullishOr` | interface | `not-needed` | Nothing to declare: write `typeof NullishOr` after `const NullishOr = v.nullish(v.string())`; the value type is `v.InferOutput<typeof NullishOr>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `NullishOr` | const | `standard` | `v.nullish(v.string())` |  |
| `suspend` | interface | `not-needed` | Nothing to declare: the type is inferred from what you write, `const Node: v.GenericSchema<unknown, Node> = v.lazy(() => v.object({ value: v.number(), children: v.array(Node) }))` | Per-combinator interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `suspend` | function | `standard` | `const Node: v.GenericSchema<unknown, Node> = v.lazy(() => v.object({ value: v.number(), children: v.array(Node) }))` | Recursive schemas: the validator has a lazy combinator |
| `check` | function | `standard` | `v.pipe(v.number(), v.check((n) => n % 2 === 0, "must be even"))` |  |
| `refine` | interface | `not-needed` | Nothing to declare: the type is inferred from what you write, `v.pipe(v.string(), v.check((s): s is `${number}px` => /^\d+px$/.test(s)))` | Per-combinator interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `refine` | function | `standard` | `v.pipe(v.string(), v.check((s): s is `${number}px` => /^\d+px$/.test(s)))` |  |
| `brand` | interface | `not-needed` | Nothing to declare: the type is inferred from what you write, `v.pipe(v.string(), v.uuid(), v.brand("UserId"))` | Per-combinator interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `brand` | function | `standard` | `v.pipe(v.string(), v.uuid(), v.brand("UserId"))` | See the Brand module: the validator owns branding |
| `fromBrand` | function | `standard` | `v.pipe(v.string(), v.uuid(), v.brand("UserId"))` | See the Brand module: the validator owns branding |
| `middlewareDecoding` | interface | `not-needed` | Nothing to declare: the type is inferred from what you write, `recover(decode(User)(input), { ParseError: () => guestUser })` | Per-combinator interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `middlewareDecoding` | function | `core` | `recover(decode(User)(input), { ParseError: () => guestUser })` | Wrap the decode op like any other op: `recover`, `mapError`, `timeout`, `traced` |
| `middlewareEncoding` | interface | `open` | Follows the constructor row (same open question). Nothing to declare: the type is inferred from what you write, `const wire = toWire(await use(loadUser(id)))` | Per-combinator interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `middlewareEncoding` | function | `open` | Q-C08-11: does `@better-effect/schema` define an encode direction? Today, a plain mapper or the validator's codec: `const wire = toWire(await use(loadUser(id)))` | Encode direction undecided (Q-C08-11) |
| `catchDecoding` | function | `standard` | `v.fallback(v.number(), 0)` | Fallback value on invalid input, where the validator has it; otherwise `recover(decode(S)(x), { ParseError: … })` |
| `catchDecodingWithContext` | function | `standard` | `v.fallback(v.number(), 0)` | Fallback value on invalid input, where the validator has it; otherwise `recover(decode(S)(x), { ParseError: … })` |
| `catchEncoding` | function | `open` | Q-C08-11: does `@better-effect/schema` define an encode direction? Today, a plain mapper or the validator's codec: `const wire = UserCodec.encode(user); const wire = r.success ? r.data : fallbackWire;` | Encode direction undecided (Q-C08-11) |
| `catchEncodingWithContext` | function | `open` | Q-C08-11: does `@better-effect/schema` define an encode direction? Today, a plain mapper or the validator's codec: `const wire = UserCodec.encode(user); const wire = r.success ? r.data : fallbackWire;` | Encode direction undecided (Q-C08-11) |
| `decodeTo` | interface | `not-needed` | Nothing to declare: the type is inferred from what you write, `v.pipe(v.string(), v.pipe(v.unknown(), v.transform(Number), v.number()), v.pipe(v.number(), v.integer()))` | Per-combinator interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `compose` | interface | `not-needed` | Nothing to declare: the type is inferred from what you write, `v.pipe(v.string(), v.pipe(v.unknown(), v.transform(Number), v.number()), v.pipe(v.number(), v.integer()))` | Per-combinator interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `decodeTo` | function | `standard` | `v.pipe(v.string(), v.pipe(v.unknown(), v.transform(Number), v.number()), v.pipe(v.number(), v.integer()))` | Chain schemas with the validator's pipe |
| `linkDecoding` | function | `standard` | `v.pipe(v.string(), v.transform((s) => s.split(",")))` | A one-way transform; the reverse direction is Q-C08-11 |
| `TrueLiterals` | const | `standard` | `v.pipe(v.picklist(['true', 'false', '1', '0', 'yes', 'no', 'on', 'off']), v.transform((s) => ['true', '1', 'yes', 'on'].includes(s)))` | Accepts "true"/"1"/"yes"/"on" and their opposites; or `v.pipe(v.picklist(["true", "false"]), v.transform((s) => s === "true"))` |
| `FalseLiterals` | const | `standard` | `v.pipe(v.picklist(['true', 'false', '1', '0', 'yes', 'no', 'on', 'off']), v.transform((s) => ['true', '1', 'yes', 'on'].includes(s)))` | Accepts "true"/"1"/"yes"/"on" and their opposites; or `v.pipe(v.picklist(["true", "false"]), v.transform((s) => s === "true"))` |
| `BooleanLiterals` | const | `standard` | `v.pipe(v.picklist(['true', 'false', '1', '0', 'yes', 'no', 'on', 'off']), v.transform((s) => ['true', '1', 'yes', 'on'].includes(s)))` | Accepts "true"/"1"/"yes"/"on" and their opposites; or `v.pipe(v.picklist(["true", "false"]), v.transform((s) => s === "true"))` |
| `decode` | function | `standard` | `v.pipe(v.string(), v.transform((s) => s.split(",")))` | A one-way transform; the reverse direction is Q-C08-11 |
| `encodeTo` | function | `open` | Q-C08-11: does `@better-effect/schema` define an encode direction? Today, a plain mapper or the validator's codec: `{ schema: v.pipe(v.pipe(v.string(), v.isoTimestamp()), v.transform((s) => new Date(s))), encode: (d) => d.toISOString() }` | Encode direction undecided (Q-C08-11) |
| `encode` | function | `open` | Q-C08-11: does `@better-effect/schema` define an encode direction? Today, a plain mapper or the validator's codec: `{ schema: v.pipe(v.string(), v.transform(Number)), encode: String }` | Encode direction undecided (Q-C08-11) |
| `WithoutConstructorDefault` | interface | `not-needed` | Nothing to write; a schema without `v.optional(S, default)` simply has none |  |
| `withConstructorDefault` | interface | `not-needed` | Nothing to declare: the type is inferred from what you write, `v.object({ role: v.optional(v.string(), "member") })` | Per-combinator interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `withConstructorDefault` | function | `standard` | `v.object({ role: v.optional(v.string(), "member") })` |  |
| `withDecodingDefaultKey` | interface | `not-needed` | Nothing to declare: the type is inferred from what you write, `v.object({ role: v.optional(v.string(), "member") })` | Per-combinator interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `DecodingDefaultOptions` | type | `standard` | `v.optional(S, value)` vs `.prefault(value)` (default applied before or after parsing) | Validator feature |
| `withDecodingDefaultKey` | function | `standard` | `v.object({ role: v.optional(v.string(), "member") })` | Defaults are a validator feature |
| `withDecodingDefaultTypeKey` | interface | `not-needed` | Nothing to declare: the type is inferred from what you write, `v.object({ role: v.optional(v.string(), "member") })` | Per-combinator interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `withDecodingDefaultTypeKey` | function | `standard` | `v.object({ role: v.optional(v.string(), "member") })` | Defaults are a validator feature |
| `withDecodingDefault` | interface | `not-needed` | Nothing to declare: the type is inferred from what you write, `v.object({ role: v.optional(v.string(), "member") })` | Per-combinator interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `withDecodingDefault` | function | `standard` | `v.object({ role: v.optional(v.string(), "member") })` | Defaults are a validator feature |
| `withDecodingDefaultType` | interface | `not-needed` | Nothing to declare: the type is inferred from what you write, `v.object({ role: v.optional(v.string(), "member") })` | Per-combinator interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `withDecodingDefaultType` | function | `standard` | `v.object({ role: v.optional(v.string(), "member") })` | Defaults are a validator feature |
| `tag` | interface | `not-needed` | Nothing to declare: the type is inferred from what you write, `v.literal("Circle")` | Per-combinator interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `tag` | function | `standard` | `v.literal("Circle")` |  |
| `tagDefaultOmit` | function | `standard` | `v.optional(v.literal("Circle"), "Circle")` |  |
| `TaggedStruct` | type | `not-needed` | Nothing to declare: write `typeof TaggedStruct` after `const TaggedStruct = v.object({ kind: v.literal("Circle"), radius: v.number() })`; the value type is `v.InferOutput<typeof TaggedStruct>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `TaggedStruct` | function | `standard` | `v.object({ kind: v.literal("Circle"), radius: v.number() })` |  |
| `toTaggedUnion` | type | `not-needed` | Nothing to declare: the type is inferred from what you write, `v.variant("kind", [Circle, Square])` | Per-combinator interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `toTaggedUnion` | function | `standard` | `v.variant("kind", [Circle, Square])` | Match with `switch (shape.kind)` |
| `TaggedUnion` | interface | `not-needed` | Nothing to declare: write `typeof TaggedUnion` after `const TaggedUnion = v.variant("kind", [Circle, Square])`; the value type is `v.InferOutput<typeof TaggedUnion>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `TaggedUnion` | function | `standard` | `v.variant("kind", [Circle, Square])` | Match with `switch (shape.kind)` |
| `Opaque` | interface | `not-needed` | Nothing to declare: the type is inferred from what you write, `const UserSchema = v.object({ id: v.string() }); interface User extends v.InferOutput<typeof UserSchema> {}` | Per-combinator interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `Opaque` | function | `standard` | `const UserSchema = v.object({ id: v.string() }); interface User extends v.InferOutput<typeof UserSchema> {}` | A named interface keeps hovers short (CC-09) |
| `instanceOf` | interface | `not-needed` | Nothing to declare: the type is inferred from what you write, `v.instance(Date)` | Per-combinator interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `instanceOf` | function | `standard` | `v.instance(Date)` |  |
| `link` | function | `standard` | `v.pipe(v.string(), v.transform((s) => s.split(",")))` | A one-way transform; the reverse direction is Q-C08-11 |
| `makeFilter` | const | `standard` | `v.pipe(v.string(), v.check((s) => s.length % 2 === 0, "even length expected"))` |  |
| `FilterIssue` | type | `standard` | The issue you report from a refinement: `ctx.addIssue({ message, path })`, or the message string of `v.check(pred, message)` |  |
| `FilterOutput` | type | `standard` | `boolean` returned from `v.check((x) => …)` |  |
| `makeFilterGroup` | function | `standard` | `v.pipe(v.string(), v.minLength(8), v.regex(/[A-Z]/), v.regex(/\d/))` | Chain several checks; each reports its own issue |
| `isTrimmed` | function | `standard` | `v.pipe(v.string(), v.check((s) => s === s.trim(), "untrimmed"))` |  |
| `isPattern` | function | `standard` | `v.pipe(v.string(), v.regex(/^[a-z0-9-]+$/))` |  |
| `isStringFinite` | function | `standard` | `v.pipe(v.string(), v.check((s) => s.trim() !== "" && Number.isFinite(Number(s))))` |  |
| `isStringBigInt` | function | `standard` | `v.pipe(v.string(), v.regex(/^-?\d+$/))` |  |
| `isStringSymbol` | function | `standard` | `v.pipe(v.string(), v.regex(/^Symbol\((.*)\)$/))` |  |
| `isUUID` | function | `standard` | `v.uuid()` |  |
| `isGUID` | function | `standard` | `v.pipe(v.string(), v.uuid())` |  |
| `isULID` | function | `standard` | `v.ulid()` |  |
| `isAscii` | function | `standard` | `v.pipe(v.string(), v.regex(/^[\x00-\x7F]*$/))` |  |
| `isBase64` | function | `standard` | `v.base64()` |  |
| `isBase64Url` | function | `standard` | `v.pipe(v.string(), v.regex(/^[A-Za-z0-9_-]*={0,2}$/))` |  |
| `isStartingWith` | function | `standard` | `v.pipe(v.string(), v.startsWith("sk_"))` |  |
| `isEndingWith` | function | `standard` | `v.pipe(v.string(), v.endsWith(".json"))` |  |
| `isIncluding` | function | `standard` | `v.pipe(v.string(), v.includes("@"))` |  |
| `isUppercased` | function | `standard` | `v.pipe(v.string(), v.check((s) => s === s.toUpperCase(), 'must be upper case'))` |  |
| `isLowercased` | function | `standard` | `v.pipe(v.string(), v.check((s) => s === s.toLowerCase(), 'must be lower case'))` |  |
| `isCapitalized` | function | `standard` | `v.pipe(v.string(), v.check((s) => s[0] === s[0]?.toUpperCase()))` |  |
| `isUncapitalized` | function | `standard` | `v.pipe(v.string(), v.check((s) => s[0] === s[0]?.toLowerCase()))` |  |
| `Finite` | interface | `not-needed` | Nothing to declare: write `typeof Finite` after `const Finite = v.pipe(v.number(), v.finite())`; the value type is `v.InferOutput<typeof Finite>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `Finite` | const | `standard` | `v.pipe(v.number(), v.finite())` |  |
| `isFinite` | const | `standard` | `v.pipe(v.number(), v.finite())` |  |
| `makeIsGreaterThan` | function | `not-needed` | `schema.refine((x) => compare(x, min) > 0)` | No Order type class: a comparator in a refinement |
| `makeIsGreaterThanOrEqualTo` | function | `not-needed` | `schema.refine((x) => compare(x, min) >= 0)` | Same |
| `makeIsLessThan` | function | `not-needed` | `schema.refine((x) => compare(x, max) < 0)` | Same |
| `makeIsLessThanOrEqualTo` | function | `not-needed` | `schema.refine((x) => compare(x, max) <= 0)` | Same |
| `makeIsBetween` | function | `not-needed` | `schema.refine((x) => compare(x, min) >= 0 && compare(x, max) <= 0)` | Same |
| `makeIsMultipleOf` | function | `not-needed` | `schema.refine((x) => remainder(x, step) === zero)` | Same |
| `isGreaterThan` | const | `standard` | `v.pipe(v.number(), v.gtValue(0))` |  |
| `isGreaterThanOrEqualTo` | const | `standard` | `v.pipe(v.number(), v.minValue(0))` |  |
| `isLessThan` | const | `standard` | `v.pipe(v.number(), v.ltValue(100))` |  |
| `isLessThanOrEqualTo` | const | `standard` | `v.pipe(v.number(), v.maxValue(100))` |  |
| `isBetween` | const | `standard` | `v.pipe(v.number(), v.minValue(1), v.maxValue(100))` |  |
| `isMultipleOf` | function | `standard` | `v.pipe(v.number(), v.multipleOf(5))` |  |
| `isInt` | function | `standard` | `v.pipe(v.number(), v.integer())` |  |
| `Int` | interface | `not-needed` | Nothing to declare: write `typeof Int` after `const Int = v.pipe(v.number(), v.integer())`; the value type is `v.InferOutput<typeof Int>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `Int` | const | `standard` | `v.pipe(v.number(), v.integer())` |  |
| `Natural` | interface | `not-needed` | Nothing to declare: write `typeof Natural` after `const Natural = v.pipe(v.number(), v.integer(), v.minValue(0))`; the value type is `v.InferOutput<typeof Natural>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `Natural` | const | `standard` | `v.pipe(v.number(), v.integer(), v.minValue(0))` |  |
| `isInt32` | function | `standard` | `v.pipe(v.number(), v.integer(), v.minValue(-(2 ** 31)), v.maxValue(2 ** 31 - 1))` |  |
| `isUint32` | function | `standard` | `v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(2 ** 32 - 1))` |  |
| `isGreaterThanDate` | const | `standard` | `v.pipe(v.date(), v.check((d) => d > after))` |  |
| `isGreaterThanOrEqualToDate` | const | `standard` | `v.pipe(v.date(), v.minValue(from))` |  |
| `isLessThanDate` | const | `standard` | `v.pipe(v.date(), v.check((d) => d < before))` |  |
| `isLessThanOrEqualToDate` | const | `standard` | `v.pipe(v.date(), v.maxValue(to))` |  |
| `isBetweenDate` | const | `standard` | `v.pipe(v.date(), v.minValue(from), v.maxValue(to))` |  |
| `isGreaterThanBigInt` | const | `standard` | `v.pipe(v.bigint(), v.gtValue(0n))` |  |
| `isGreaterThanOrEqualToBigInt` | const | `standard` | `v.pipe(v.bigint(), v.minValue(0n))` |  |
| `isLessThanBigInt` | const | `standard` | `v.pipe(v.bigint(), v.ltValue(100n))` |  |
| `isLessThanOrEqualToBigInt` | const | `standard` | `v.pipe(v.bigint(), v.maxValue(100n))` |  |
| `isBetweenBigInt` | const | `standard` | `v.pipe(v.bigint(), v.minValue(1n), v.maxValue(100n))` |  |
| `isMinLength` | function | `standard` | `v.pipe(v.string(), v.minLength(3))` |  |
| `isNonEmpty` | function | `standard` | `v.pipe(v.array(v.string()), v.minLength(1))` |  |
| `isMaxLength` | function | `standard` | `v.pipe(v.string(), v.maxLength(64))` |  |
| `isBetweenLength` | function | `standard` | `v.pipe(v.string(), v.minLength(3), v.maxLength(64))` |  |
| `isMinCodePoints` | function | `standard` | `v.pipe(v.string(), v.check((s) => [...s].length >= 3))` | Spread counts code points, `.length` counts UTF-16 units |
| `isMaxCodePoints` | function | `standard` | `v.pipe(v.string(), v.check((s) => [...s].length <= 64))` |  |
| `isBetweenCodePoints` | function | `standard` | `v.pipe(v.string(), v.check((s) => { const n = [...s].length; return n >= 3 && n <= 64; }))` |  |
| `isMinSize` | function | `standard` | `v.pipe(v.set(v.string()), v.minSize(1))` |  |
| `isMaxSize` | function | `standard` | `v.pipe(v.set(v.string()), v.maxSize(10))` |  |
| `isBetweenSize` | function | `standard` | `v.pipe(v.set(v.string()), v.minSize(1), v.maxSize(10))` |  |
| `isMinProperties` | function | `standard` | `v.pipe(v.record(v.string(), v.unknown()), v.check((o) => Object.keys(o).length >= 1))` |  |
| `isMaxProperties` | function | `standard` | `v.pipe(v.record(v.string(), v.unknown()), v.check((o) => Object.keys(o).length <= 20))` |  |
| `isBetweenProperties` | function | `standard` | `v.pipe(v.record(v.string(), v.unknown()), v.check((o) => { const n = Object.keys(o).length; return n >= 1 && n <= 20; }))` |  |
| `isPropertyNames` | function | `standard` | `v.record(v.pipe(v.string(), v.regex(/^[a-z_]+$/)), v.unknown())` | The key schema of a record constrains property names |
| `isUnique` | function | `standard` | `v.pipe(v.array(v.string()), v.check((xs) => new Set(xs).size === xs.length, "duplicates"))` |  |
| `isUniqueKey` | function | `standard` | `v.pipe(v.array(Item), v.check((xs) => new Set(xs.map((x) => x.id)).size === xs.length, "duplicate id"))` |  |
| `NonEmptyString` | interface | `not-needed` | Nothing to declare: write `typeof NonEmptyString` after `const NonEmptyString = v.pipe(v.string(), v.minLength(1))`; the value type is `v.InferOutput<typeof NonEmptyString>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `NonEmptyString` | const | `standard` | `v.pipe(v.string(), v.minLength(1))` |  |
| `Char` | interface | `not-needed` | Nothing to declare: write `typeof Char` after `const Char = v.pipe(v.string(), v.length(1))`; the value type is `v.InferOutput<typeof Char>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `Char` | const | `standard` | `v.pipe(v.string(), v.length(1))` |  |
| `ErrorInstance` | interface | `not-needed` | Nothing to declare: write `typeof ErrorInstance` after `const ErrorInstance = v.instance(Error)`; the value type is `v.InferOutput<typeof ErrorInstance>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `ErrorOptions` | interface | `package` | `new ParseError({ issues })` is built by `decode`; format with `issues.map((i) => i.path?.join(".") + ": " + i.message)` | `@better-effect/schema` |
| `ErrorInstance` | function | `standard` | `v.instance(Error)` |  |
| `Defect` | interface | `not-needed` | Nothing to declare: write `typeof Defect` after `const Defect = v.pipe(v.unknown(), v.transform((e) => (e instanceof Error ? { name: e.name, message: e.message } : { message: String(e) })))`; the value type is `v.InferOutput<typeof Defect>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `Defect` | function | `standard` | `v.pipe(v.unknown(), v.transform((e) => (e instanceof Error ? { name: e.name, message: e.message } : { message: String(e) })))` | A defect is any thrown value (DL-27); on the wire reduce it to name and message |
| `$ReadonlyMap` | interface | `not-needed` | Nothing to declare: write `typeof ReadonlyMap` after `const ReadonlyMap = v.map(v.string(), v.number())`; the value type is `v.InferOutput<typeof ReadonlyMap>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `ReadonlyMapIso` | type | `not-needed` | `[...map]` (entries array) is the plain view of a `Map` | No Iso types |
| `ReadonlyMap` | function | `standard` | `v.map(v.string(), v.number())` |  |
| `$ReadonlySet` | interface | `not-needed` | Nothing to declare: write `typeof ReadonlySet` after `const ReadonlySet = v.set(v.string())`; the value type is `v.InferOutput<typeof ReadonlySet>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `ReadonlySetIso` | type | `not-needed` | `[...set]` is the plain view of a `Set` | No Iso types |
| `ReadonlySet` | function | `standard` | `v.set(v.string())` |  |
| `RegExp` | interface | `not-needed` | Nothing to declare: write `typeof RegExp` after `const RegExp = v.instance(RegExp)`; the value type is `v.InferOutput<typeof RegExp>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `RegExp` | const | `standard` | `v.instance(RegExp)` |  |
| `URL` | interface | `not-needed` | Nothing to declare: write `typeof URL` after `const URL = v.instance(URL)`; the value type is `v.InferOutput<typeof URL>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `URL` | const | `standard` | `v.instance(URL)` |  |
| `URLFromString` | interface | `not-needed` | Nothing to declare: write `typeof URLFromString` after `const URLFromString = v.pipe(v.string(), v.url(), v.transform((s) => new URL(s)))`; the value type is `v.InferOutput<typeof URLFromString>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `URLFromString` | const | `standard` | `v.pipe(v.string(), v.url(), v.transform((s) => new URL(s)))` |  |
| `Date` | interface | `not-needed` | Nothing to declare: write `typeof Date` after `const Date = v.date()`; the value type is `v.InferOutput<typeof Date>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `Date` | const | `standard` | `v.date()` |  |
| `DateFromString` | interface | `not-needed` | Nothing to declare: write `typeof DateFromString` after `const DateFromString = v.pipe(v.string(), v.isoTimestamp(), v.transform((s) => new Date(s)))`; the value type is `v.InferOutput<typeof DateFromString>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `DateFromString` | const | `standard` | `v.pipe(v.string(), v.isoTimestamp(), v.transform((s) => new Date(s)))` |  |
| `DateFromMillis` | interface | `not-needed` | Nothing to declare: write `typeof DateFromMillis` after `const DateFromMillis = v.pipe(v.number(), v.transform((ms) => new Date(ms)))`; the value type is `v.InferOutput<typeof DateFromMillis>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `DateFromMillis` | const | `standard` | `v.pipe(v.number(), v.transform((ms) => new Date(ms)))` |  |
| `fromJsonString` | interface | `not-needed` | Nothing to declare: the type is inferred from what you write, `v.pipe(v.string(), v.transform((s) => JSON.parse(s)), Payload)` | Per-combinator interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `fromJsonString` | function | `standard` | `v.pipe(v.string(), v.transform((s) => JSON.parse(s)), Payload)` | A `JSON.parse` throw should become an issue: use the validator's JSON codec where it has one |
| `UnknownFromJsonString` | const | `standard` | `v.pipe(v.string(), v.transform((s): unknown => JSON.parse(s)))` |  |
| `File` | interface | `not-needed` | Nothing to declare: write `typeof File` after `const File = v.file()`; the value type is `v.InferOutput<typeof File>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `File` | const | `standard` | `v.file()` |  |
| `FormData` | interface | `not-needed` | Nothing to declare: write `typeof FormData` after `const FormData = v.instance(FormData)`; the value type is `v.InferOutput<typeof FormData>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `FormData` | const | `standard` | `v.instance(FormData)` |  |
| `fromFormData` | interface | `not-needed` | Nothing to declare: the type is inferred from what you write, `decode(SignupForm)(Object.fromEntries(formData))` | Per-combinator interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `fromFormData` | function | `standard` | `decode(SignupForm)(Object.fromEntries(formData))` | Repeated fields: `formData.getAll("tag")`; nested bracket paths are a framework concern |
| `URLSearchParams` | interface | `not-needed` | Nothing to declare: write `typeof URLSearchParams` after `const URLSearchParams = v.instance(URLSearchParams)`; the value type is `v.InferOutput<typeof URLSearchParams>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `URLSearchParams` | const | `standard` | `v.instance(URLSearchParams)` |  |
| `fromURLSearchParams` | interface | `not-needed` | Nothing to declare: the type is inferred from what you write, `decode(Query)(Object.fromEntries(url.searchParams))` | Per-combinator interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `fromURLSearchParams` | function | `standard` | `decode(Query)(Object.fromEntries(url.searchParams))` | Use `v.pipe(v.unknown(), v.transform(Number), v.number())` for numeric params |
| `NumberFromString` | interface | `not-needed` | Nothing to declare: write `typeof NumberFromString` after `const NumberFromString = v.pipe(v.unknown(), v.transform(Number), v.number())`; the value type is `v.InferOutput<typeof NumberFromString>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `NumberFromString` | const | `standard` | `v.pipe(v.unknown(), v.transform(Number), v.number())` |  |
| `FiniteFromString` | interface | `not-needed` | Nothing to declare: write `typeof FiniteFromString` after `const FiniteFromString = v.pipe(v.unknown(), v.transform(Number), v.number(), v.finite())`; the value type is `v.InferOutput<typeof FiniteFromString>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `FiniteFromString` | const | `standard` | `v.pipe(v.unknown(), v.transform(Number), v.number(), v.finite())` |  |
| `BigIntFromString` | interface | `not-needed` | Nothing to declare: write `typeof BigIntFromString` after `const BigIntFromString = v.pipe(v.unknown(), v.transform((x) => BigInt(x as string)), v.bigint())`; the value type is `v.InferOutput<typeof BigIntFromString>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `BigIntFromString` | const | `standard` | `v.pipe(v.unknown(), v.transform((x) => BigInt(x as string)), v.bigint())` |  |
| `Trimmed` | interface | `not-needed` | Nothing to declare: write `typeof Trimmed` after `const Trimmed = v.pipe(v.string(), v.check((s) => s === s.trim(), "untrimmed"))`; the value type is `v.InferOutput<typeof Trimmed>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `Trimmed` | const | `standard` | `v.pipe(v.string(), v.check((s) => s === s.trim(), "untrimmed"))` |  |
| `Trim` | interface | `not-needed` | Nothing to declare: write `typeof Trim` after `const Trim = v.pipe(v.string(), v.trim())`; the value type is `v.InferOutput<typeof Trim>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `Trim` | const | `standard` | `v.pipe(v.string(), v.trim())` |  |
| `StringFromBase64` | interface | `not-needed` | Nothing to declare: write `typeof StringFromBase64` after `const StringFromBase64 = v.pipe(v.string(), v.base64(), v.transform((s) => new TextDecoder().decode(Uint8Array.fromBase64(s))))`; the value type is `v.InferOutput<typeof StringFromBase64>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` Node 24 (C-02; floor is Node ≥ 24, DL-36): `new Uint8Array(Buffer.from(s, 'base64'))`. |
| `StringFromBase64` | const | `standard` | `v.pipe(v.string(), v.base64(), v.transform((s) => new TextDecoder().decode(Uint8Array.fromBase64(s))))` | `Uint8Array.fromBase64` is ES2026; older runtimes: `atob` |
| `StringFromBase64Url` | interface | `not-needed` | Nothing to declare: write `typeof StringFromBase64Url` after `const StringFromBase64Url = v.pipe(v.string(), v.regex(/^[A-Za-z0-9_-]*={0,2}$/), v.transform((s) => new TextDecoder().decode(Uint8Array.fromBase64(s, { alphabet: "base64url" }))))`; the value type is `v.InferOutput<typeof StringFromBase64Url>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` Node 24 (C-02; floor is Node ≥ 24, DL-36): `new Uint8Array(Buffer.from(s, 'base64url'))`. |
| `StringFromBase64Url` | const | `standard` | `v.pipe(v.string(), v.regex(/^[A-Za-z0-9_-]*={0,2}$/), v.transform((s) => new TextDecoder().decode(Uint8Array.fromBase64(s, { alphabet: "base64url" }))))` | Node 24 (C-02; floor is Node ≥ 24, DL-36): `new Uint8Array(Buffer.from(s, 'base64url'))`. |
| `StringFromHex` | interface | `not-needed` | Nothing to declare: write `typeof StringFromHex` after `const StringFromHex = v.pipe(v.string(), v.hexadecimal(), v.transform((s) => new TextDecoder().decode(Uint8Array.fromHex(s))))`; the value type is `v.InferOutput<typeof StringFromHex>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` Node 24 (C-02; floor is Node ≥ 24, DL-36): `new Uint8Array(Buffer.from(s, 'hex'))`. |
| `StringFromHex` | const | `standard` | `v.pipe(v.string(), v.hexadecimal(), v.transform((s) => new TextDecoder().decode(Uint8Array.fromHex(s))))` | Node 24 (C-02; floor is Node ≥ 24, DL-36): `new Uint8Array(Buffer.from(s, 'hex'))`. |
| `StringFromUriComponent` | interface | `not-needed` | Nothing to declare: write `typeof StringFromUriComponent` after `const StringFromUriComponent = v.pipe(v.string(), v.transform((s) => decodeURIComponent(s)))`; the value type is `v.InferOutput<typeof StringFromUriComponent>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `StringFromUriComponent` | const | `standard` | `v.pipe(v.string(), v.transform((s) => decodeURIComponent(s)))` |  |
| `PropertyKey` | const | `standard` | `v.union([v.string(), v.number(), v.symbol()])` |  |
| `StandardSchemaV1FailureResult` | const | `standard` | `v.object({ issues: v.array(v.object({ message: v.string(), path: v.optional(v.array(v.unknown())) })) })` | Type: `StandardSchemaV1.FailureResult` from `@standard-schema/spec` |
| `BooleanFromBit` | interface | `not-needed` | Nothing to declare: write `typeof BooleanFromBit` after `const BooleanFromBit = v.pipe(v.union([v.literal(0), v.literal(1)]), v.transform((bit) => bit === 1))`; the value type is `v.InferOutput<typeof BooleanFromBit>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `BooleanFromBit` | const | `standard` | `v.pipe(v.union([v.literal(0), v.literal(1)]), v.transform((bit) => bit === 1))` |  |
| `Uint8Array` | interface | `not-needed` | Nothing to declare: write `typeof Uint8Array` after `const Uint8Array = v.instance(Uint8Array)`; the value type is `v.InferOutput<typeof Uint8Array>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `Uint8Array` | const | `standard` | `v.instance(Uint8Array)` |  |
| `Uint8ArrayFromBase64` | interface | `not-needed` | Nothing to declare: write `typeof Uint8ArrayFromBase64` after `const Uint8ArrayFromBase64 = v.pipe(v.string(), v.base64(), v.transform((s) => Uint8Array.fromBase64(s)))`; the value type is `v.InferOutput<typeof Uint8ArrayFromBase64>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` Node 24 (C-02; floor is Node ≥ 24, DL-36): `new Uint8Array(Buffer.from(s, 'base64'))`. |
| `Uint8ArrayFromBase64` | const | `standard` | `v.pipe(v.string(), v.base64(), v.transform((s) => Uint8Array.fromBase64(s)))` | Node 24 (C-02; floor is Node ≥ 24, DL-36): `new Uint8Array(Buffer.from(s, 'base64'))`. |
| `Uint8ArrayFromBase64Url` | interface | `not-needed` | Nothing to declare: write `typeof Uint8ArrayFromBase64Url` after `const Uint8ArrayFromBase64Url = v.pipe(v.string(), v.regex(/^[A-Za-z0-9_-]*={0,2}$/), v.transform((s) => Uint8Array.fromBase64(s, { alphabet: "base64url" })))`; the value type is `v.InferOutput<typeof Uint8ArrayFromBase64Url>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` Node 24 (C-02; floor is Node ≥ 24, DL-36): `new Uint8Array(Buffer.from(s, 'base64url'))`. |
| `Uint8ArrayFromBase64Url` | const | `standard` | `v.pipe(v.string(), v.regex(/^[A-Za-z0-9_-]*={0,2}$/), v.transform((s) => Uint8Array.fromBase64(s, { alphabet: "base64url" })))` | Node 24 (C-02; floor is Node ≥ 24, DL-36): `new Uint8Array(Buffer.from(s, 'base64url'))`. |
| `Uint8ArrayFromHex` | interface | `not-needed` | Nothing to declare: write `typeof Uint8ArrayFromHex` after `const Uint8ArrayFromHex = v.pipe(v.string(), v.hexadecimal(), v.transform((s) => Uint8Array.fromHex(s)))`; the value type is `v.InferOutput<typeof Uint8ArrayFromHex>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` Node 24 (C-02; floor is Node ≥ 24, DL-36): `new Uint8Array(Buffer.from(s, 'hex'))`. |
| `Uint8ArrayFromHex` | const | `standard` | `v.pipe(v.string(), v.hexadecimal(), v.transform((s) => Uint8Array.fromHex(s)))` | Node 24 (C-02; floor is Node ≥ 24, DL-36): `new Uint8Array(Buffer.from(s, 'hex'))`. |
| `isGreaterThanBigDecimal` | const | `out-of-scope` | `v.pipe(v.string(), v.check((s) => new Decimal(s).gt(min)))` | Decimal library comparison (see BigDecimal) |
| `isGreaterThanOrEqualToBigDecimal` | const | `out-of-scope` | `v.pipe(v.string(), v.check((s) => new Decimal(s).gte(min)))` | Same |
| `isLessThanBigDecimal` | const | `out-of-scope` | `v.pipe(v.string(), v.check((s) => new Decimal(s).lt(max)))` | Same |
| `isLessThanOrEqualToBigDecimal` | const | `out-of-scope` | `v.pipe(v.string(), v.check((s) => new Decimal(s).lte(max)))` | Same |
| `isBetweenBigDecimal` | const | `out-of-scope` | `v.pipe(v.string(), v.check((s) => { const d = new Decimal(s); return d.gte(min) && d.lte(max); }))` | Same |
| `BigDecimal` | interface | `out-of-scope` | Nothing to declare: write `typeof BigDecimal` after `const BigDecimal = v.custom<Decimal>((x) => x instanceof Decimal)`; the value type is `v.InferOutput<typeof BigDecimal>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `BigDecimal` | const | `out-of-scope` | `v.custom<Decimal>((x) => x instanceof Decimal)` | No decimal type in better-effect (see BigDecimal); `Decimal` from a decimal library |
| `BigDecimalFromString` | interface | `out-of-scope` | Nothing to declare: write `typeof BigDecimalFromString` after `const BigDecimalFromString = v.pipe(v.string(), v.regex(/^-?\d+(\.\d+)?$/), v.transform((s) => new Decimal(s)))`; the value type is `v.InferOutput<typeof BigDecimalFromString>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `BigDecimalFromString` | const | `out-of-scope` | `v.pipe(v.string(), v.regex(/^-?\d+(\.\d+)?$/), v.transform((s) => new Decimal(s)))` | Decimal library of your choice |
| `Rational` | interface | `out-of-scope` | Nothing to declare: write `typeof Rational` after `const Rational = v.object({ numerator: v.bigint(), denominator: v.pipe(v.bigint(), v.check((d) => d !== 0n)) })`; the value type is `v.InferOutput<typeof Rational>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `Rational` | const | `out-of-scope` | `v.object({ numerator: v.bigint(), denominator: v.pipe(v.bigint(), v.check((d) => d !== 0n)) })` | No rational type in better-effect |
| `RationalFromString` | interface | `out-of-scope` | Nothing to declare: write `typeof RationalFromString` after `const RationalFromString = v.pipe(v.string(), v.regex(/^-?\d+\/\d+$/), v.transform((s) => { const [n, d] = s.split("/"); return { numerator: BigInt(n), denominator: BigInt(d) }; }))`; the value type is `v.InferOutput<typeof RationalFromString>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `RationalFromString` | const | `out-of-scope` | `v.pipe(v.string(), v.regex(/^-?\d+\/\d+$/), v.transform((s) => { const [n, d] = s.split("/"); return { numerator: BigInt(n), denominator: BigInt(d) }; }))` |  |
| `ByteSize` | interface | `not-needed` | Nothing to declare: write `typeof ByteSize` after `const ByteSize = v.pipe(v.number(), v.integer(), v.minValue(0))`; the value type is `v.InferOutput<typeof ByteSize>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `ByteSize` | const | `not-needed` | `v.pipe(v.number(), v.integer(), v.minValue(0))` | A byte size is a number of bytes (see ByteSize) |
| `ByteSizeFromString` | interface | `not-needed` | Nothing to declare: write `typeof ByteSizeFromString` after `const ByteSizeFromString = v.pipe(v.string(), v.regex(/^\d+(\.\d+)?\s?(B\|kB\|MB\|GB\|KiB\|MiB\|GiB)$/), v.transform(parseBytes))`; the value type is `v.InferOutput<typeof ByteSizeFromString>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `ByteSizeFromString` | const | `not-needed` | `v.pipe(v.string(), v.regex(/^\d+(\.\d+)?\s?(B\|kB\|MB\|GB\|KiB\|MiB\|GiB)$/), v.transform(parseBytes))` | `parseBytes` is ten lines or a small library |
| `ByteSizeFromBigInt` | interface | `not-needed` | Nothing to declare: write `typeof ByteSizeFromBigInt` after `const ByteSizeFromBigInt = v.pipe(v.bigint(), v.minValue(0n))`; the value type is `v.InferOutput<typeof ByteSizeFromBigInt>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `ByteSizeFromBigInt` | const | `not-needed` | `v.pipe(v.bigint(), v.minValue(0n))` |  |
| `ByteSizeFromNumber` | interface | `not-needed` | Nothing to declare: write `typeof ByteSizeFromNumber` after `const ByteSizeFromNumber = v.pipe(v.number(), v.integer(), v.minValue(0))`; the value type is `v.InferOutput<typeof ByteSizeFromNumber>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `ByteSizeFromNumber` | const | `not-needed` | `v.pipe(v.number(), v.integer(), v.minValue(0))` | A byte size is a number of bytes (see ByteSize) |
| `CauseReason` | interface | `not-needed` | Nothing to declare: write `typeof CauseReason` after `const CauseReason = v.variant("name", [NotFoundWire, ForbiddenWire])`; the value type is `v.InferOutput<typeof CauseReason>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `CauseReasonIso` | type | `not-needed` | `{ name: "NotFound", id }`: a `Tagged` failure is already plain data | No Cause, no Iso types |
| `CauseReason` | function | `not-needed` | `v.variant("name", [NotFoundWire, ForbiddenWire])` | No Cause (DL-27): what crosses a wire is the tagged failure |
| `Cause` | interface | `not-needed` | Nothing to declare: write `typeof Cause` after `const Cause = v.variant("name", [NotFoundWire, ForbiddenWire])`; the value type is `v.InferOutput<typeof Cause>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `CauseIso` | type | `not-needed` | `{ name: "NotFound", id }` | Same |
| `Cause` | function | `not-needed` | `v.variant("name", [NotFoundWire, ForbiddenWire])` | No Cause (DL-27): what crosses a wire is the tagged failure |
| `Chunk` | interface | `not-needed` | Nothing to declare: write `typeof Chunk` after `const Chunk = v.array(v.string())`; the value type is `v.InferOutput<typeof Chunk>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `ChunkIso` | type | `not-needed` | `readonly T[]` | No Chunk |
| `Chunk` | function | `not-needed` | `v.array(v.string())` | No Chunk; arrays |
| `DateTimeUtc` | interface | `not-needed` | Nothing to declare: write `typeof DateTimeUtc` after `const DateTimeUtc = v.instance(Temporal.Instant)`; the value type is `v.InferOutput<typeof DateTimeUtc>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` Node 24 (C-02; floor is Node ≥ 24, DL-36): no native `Temporal`; use ms numbers and `Date`, or opt in to `temporal-polyfill`. |
| `DateTimeUtc` | const | `standard` | `v.instance(Temporal.Instant)` | Application code; `@better-effect/*` packages do not depend on Temporal. Without it: `v.date()` Node 24 (C-02; floor is Node ≥ 24, DL-36): no native `Temporal`; use ms numbers and `Date`, or opt in to `temporal-polyfill`. |
| `DateTimeUtcFromDate` | interface | `not-needed` | Nothing to declare: write `typeof DateTimeUtcFromDate` after `const DateTimeUtcFromDate = v.pipe(v.date(), v.transform((d) => Temporal.Instant.fromEpochMilliseconds(d.getTime())))`; the value type is `v.InferOutput<typeof DateTimeUtcFromDate>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `DateTimeUtcFromDate` | const | `standard` | `v.pipe(v.date(), v.transform((d) => Temporal.Instant.fromEpochMilliseconds(d.getTime())))` |  |
| `DateTimeUtcFromString` | interface | `not-needed` | Nothing to declare: write `typeof DateTimeUtcFromString` after `const DateTimeUtcFromString = v.pipe(v.string(), v.isoTimestamp(), v.transform((s) => Temporal.Instant.from(s)))`; the value type is `v.InferOutput<typeof DateTimeUtcFromString>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` Node 24 (C-02; floor is Node ≥ 24, DL-36): no native `Temporal`; use ms numbers and `Date`, or opt in to `temporal-polyfill`. |
| `DateTimeUtcFromString` | const | `standard` | `v.pipe(v.string(), v.isoTimestamp(), v.transform((s) => Temporal.Instant.from(s)))` | Without Temporal: `v.pipe(v.string(), v.isoTimestamp(), v.transform((s) => new Date(s)))` |
| `DateTimeUtcFromHttpDate` | interface | `not-needed` | Nothing to declare: write `typeof DateTimeUtcFromHttpDate` after `const DateTimeUtcFromHttpDate = v.pipe(v.string(), v.transform((s) => new Date(s)), v.check((d) => !Number.isNaN(d.getTime())))`; the value type is `v.InferOutput<typeof DateTimeUtcFromHttpDate>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `DateTimeUtcFromHttpDate` | const | `standard` | `v.pipe(v.string(), v.transform((s) => new Date(s)), v.check((d) => !Number.isNaN(d.getTime())))` | `Date` parses the HTTP date format natively |
| `DateTimeUtcFromMillis` | interface | `not-needed` | Nothing to declare: write `typeof DateTimeUtcFromMillis` after `const DateTimeUtcFromMillis = v.pipe(v.number(), v.transform((ms) => Temporal.Instant.fromEpochMilliseconds(ms)))`; the value type is `v.InferOutput<typeof DateTimeUtcFromMillis>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `DateTimeUtcFromMillis` | const | `standard` | `v.pipe(v.number(), v.transform((ms) => Temporal.Instant.fromEpochMilliseconds(ms)))` |  |
| `TimeZoneOffset` | interface | `not-needed` | Nothing to declare: write `typeof TimeZoneOffset` after `const TimeZoneOffset = v.pipe(v.number(), v.integer(), v.minValue(-64_800_000), v.maxValue(64_800_000))`; the value type is `v.InferOutput<typeof TimeZoneOffset>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `TimeZoneOffset` | const | `standard` | `v.pipe(v.number(), v.integer(), v.minValue(-64_800_000), v.maxValue(64_800_000))` | Offset in milliseconds |
| `TimeZoneNamed` | interface | `not-needed` | Nothing to declare: write `typeof TimeZoneNamed` after `const TimeZoneNamed = v.pipe(v.string(), v.check((z) => Intl.supportedValuesOf("timeZone").includes(z), "unknown time zone"))`; the value type is `v.InferOutput<typeof TimeZoneNamed>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `TimeZoneNamed` | const | `standard` | `v.pipe(v.string(), v.check((z) => Intl.supportedValuesOf("timeZone").includes(z), "unknown time zone"))` |  |
| `TimeZoneNamedFromString` | interface | `not-needed` | Nothing to declare: write `typeof TimeZoneNamedFromString` after `const TimeZoneNamedFromString = v.pipe(v.string(), v.check((z) => Intl.supportedValuesOf("timeZone").includes(z), "unknown time zone"))`; the value type is `v.InferOutput<typeof TimeZoneNamedFromString>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `TimeZoneNamedFromString` | const | `standard` | `v.pipe(v.string(), v.check((z) => Intl.supportedValuesOf("timeZone").includes(z), "unknown time zone"))` |  |
| `TimeZone` | interface | `not-needed` | Nothing to declare: write `typeof TimeZone` after `const TimeZone = v.union([v.pipe(v.string(), v.regex(/^[+-]\d{2}:\d{2}$/)), v.pipe(v.string(), v.check((z) => Intl.supportedValuesOf("timeZone").includes(z)))])`; the value type is `v.InferOutput<typeof TimeZone>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `TimeZone` | const | `standard` | `v.union([v.pipe(v.string(), v.regex(/^[+-]\d{2}:\d{2}$/)), v.pipe(v.string(), v.check((z) => Intl.supportedValuesOf("timeZone").includes(z)))])` |  |
| `TimeZoneFromString` | interface | `not-needed` | Nothing to declare: write `typeof TimeZoneFromString` after `const TimeZoneFromString = v.union([v.pipe(v.string(), v.regex(/^[+-]\d{2}:\d{2}$/)), v.pipe(v.string(), v.check((z) => Intl.supportedValuesOf("timeZone").includes(z)))])`; the value type is `v.InferOutput<typeof TimeZoneFromString>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `TimeZoneFromString` | const | `standard` | `v.union([v.pipe(v.string(), v.regex(/^[+-]\d{2}:\d{2}$/)), v.pipe(v.string(), v.check((z) => Intl.supportedValuesOf("timeZone").includes(z)))])` |  |
| `DateTimeZoned` | interface | `not-needed` | Nothing to declare: write `typeof DateTimeZoned` after `const DateTimeZoned = v.instance(Temporal.ZonedDateTime)`; the value type is `v.InferOutput<typeof DateTimeZoned>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` Node 24 (C-02; floor is Node ≥ 24, DL-36): no native `Temporal`; use ms numbers and `Date`, or opt in to `temporal-polyfill`. |
| `DateTimeZoned` | const | `standard` | `v.instance(Temporal.ZonedDateTime)` | Node 24 (C-02; floor is Node ≥ 24, DL-36): no native `Temporal`; use ms numbers and `Date`, or opt in to `temporal-polyfill`. |
| `DateTimeZonedFromString` | interface | `not-needed` | Nothing to declare: write `typeof DateTimeZonedFromString` after `const DateTimeZonedFromString = v.pipe(v.string(), v.transform((s) => Temporal.ZonedDateTime.from(s)))`; the value type is `v.InferOutput<typeof DateTimeZonedFromString>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` Node 24 (C-02; floor is Node ≥ 24, DL-36): no native `Temporal`; use ms numbers and `Date`, or opt in to `temporal-polyfill`. |
| `DateTimeZonedFromString` | const | `standard` | `v.pipe(v.string(), v.transform((s) => Temporal.ZonedDateTime.from(s)))` | Wrap in the validator's try/issue mechanism: `from` throws on bad input Node 24 (C-02; floor is Node ≥ 24, DL-36): no native `Temporal`; use ms numbers and `Date`, or opt in to `temporal-polyfill`. |
| `MacAddress` | interface | `out-of-scope` | Nothing to declare: write `typeof MacAddress` after `const MacAddress = v.mac()`; the value type is `v.InferOutput<typeof MacAddress>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `MacAddress` | const | `out-of-scope` | `v.mac()` | Network address modelling is not a better-effect area; the string is the value, checked by the validator |
| `MacAddressFromString` | interface | `out-of-scope` | Nothing to declare: write `typeof MacAddressFromString` after `const MacAddressFromString = v.mac()`; the value type is `v.InferOutput<typeof MacAddressFromString>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `MacAddressFromString` | const | `out-of-scope` | `v.mac()` | Same line as the plain schema: there is no separate parsed form to convert to |
| `Ipv4Address` | interface | `out-of-scope` | Nothing to declare: write `typeof Ipv4Address` after `const Ipv4Address = v.ipv4()`; the value type is `v.InferOutput<typeof Ipv4Address>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `Ipv4Address` | const | `out-of-scope` | `v.ipv4()` | Network address modelling is not a better-effect area; the string is the value, checked by the validator |
| `Ipv4AddressFromString` | interface | `out-of-scope` | Nothing to declare: write `typeof Ipv4AddressFromString` after `const Ipv4AddressFromString = v.ipv4()`; the value type is `v.InferOutput<typeof Ipv4AddressFromString>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `Ipv4AddressFromString` | const | `out-of-scope` | `v.ipv4()` | Same line as the plain schema: there is no separate parsed form to convert to |
| `Ipv6Address` | interface | `out-of-scope` | Nothing to declare: write `typeof Ipv6Address` after `const Ipv6Address = v.ipv6()`; the value type is `v.InferOutput<typeof Ipv6Address>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `Ipv6Address` | const | `out-of-scope` | `v.ipv6()` | Network address modelling is not a better-effect area; the string is the value, checked by the validator |
| `Ipv6AddressFromString` | interface | `out-of-scope` | Nothing to declare: write `typeof Ipv6AddressFromString` after `const Ipv6AddressFromString = v.ipv6()`; the value type is `v.InferOutput<typeof Ipv6AddressFromString>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `Ipv6AddressFromString` | const | `out-of-scope` | `v.ipv6()` | Same line as the plain schema: there is no separate parsed form to convert to |
| `IpAddress` | interface | `out-of-scope` | Nothing to declare: write `typeof IpAddress` after `const IpAddress = v.union([v.ipv4(), v.ipv6()])`; the value type is `v.InferOutput<typeof IpAddress>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `IpAddress` | const | `out-of-scope` | `v.union([v.ipv4(), v.ipv6()])` | Network address modelling is not a better-effect area; the string is the value, checked by the validator |
| `IpAddressFromString` | interface | `out-of-scope` | Nothing to declare: write `typeof IpAddressFromString` after `const IpAddressFromString = v.union([v.ipv4(), v.ipv6()])`; the value type is `v.InferOutput<typeof IpAddressFromString>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `IpAddressFromString` | const | `out-of-scope` | `v.union([v.ipv4(), v.ipv6()])` | Same line as the plain schema: there is no separate parsed form to convert to |
| `IpMulticastAddress` | interface | `out-of-scope` | Nothing to declare: write `typeof IpMulticastAddress` after `const IpMulticastAddress = v.pipe(v.union([v.ipv4(), v.ipv6()]), v.check((s) => ipaddr.parse(s).range() === "multicast"))`; the value type is `v.InferOutput<typeof IpMulticastAddress>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `IpMulticastAddress` | const | `out-of-scope` | `v.pipe(v.union([v.ipv4(), v.ipv6()]), v.check((s) => ipaddr.parse(s).range() === "multicast"))` | Network address modelling is not a better-effect area; the string is the value, checked by the validator plus an IP library |
| `IpMulticastAddressFromString` | interface | `out-of-scope` | Nothing to declare: write `typeof IpMulticastAddressFromString` after `const IpMulticastAddressFromString = v.pipe(v.union([v.ipv4(), v.ipv6()]), v.check((s) => ipaddr.parse(s).range() === "multicast"))`; the value type is `v.InferOutput<typeof IpMulticastAddressFromString>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `IpMulticastAddressFromString` | const | `out-of-scope` | `v.pipe(v.union([v.ipv4(), v.ipv6()]), v.check((s) => ipaddr.parse(s).range() === "multicast"))` | Same line as the plain schema: there is no separate parsed form to convert to |
| `MacMulticastAddress` | interface | `out-of-scope` | Nothing to declare: write `typeof MacMulticastAddress` after `const MacMulticastAddress = v.pipe(v.string(), v.mac48(), v.check((m) => (Number.parseInt(m.slice(0, 2), 16)) & 1) === 1)`; the value type is `v.InferOutput<typeof MacMulticastAddress>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `MacMulticastAddress` | const | `out-of-scope` | `v.pipe(v.string(), v.mac48(), v.check((m) => (Number.parseInt(m.slice(0, 2), 16)) & 1) === 1)` | Network address modelling is not a better-effect area; the string is the value, checked by the validator |
| `MacMulticastAddressFromString` | interface | `out-of-scope` | Nothing to declare: write `typeof MacMulticastAddressFromString` after `const MacMulticastAddressFromString = v.pipe(v.string(), v.mac48(), v.check((m) => (Number.parseInt(m.slice(0, 2), 16)) & 1) === 1)`; the value type is `v.InferOutput<typeof MacMulticastAddressFromString>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `MacMulticastAddressFromString` | const | `out-of-scope` | `v.pipe(v.string(), v.mac48(), v.check((m) => (Number.parseInt(m.slice(0, 2), 16)) & 1) === 1)` | Same line as the plain schema: there is no separate parsed form to convert to |
| `IpUnicastAddress` | interface | `out-of-scope` | Nothing to declare: write `typeof IpUnicastAddress` after `const IpUnicastAddress = v.pipe(v.union([v.ipv4(), v.ipv6()]), v.check((s) => ipaddr.parse(s).range() === "unicast"))`; the value type is `v.InferOutput<typeof IpUnicastAddress>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `IpUnicastAddress` | const | `out-of-scope` | `v.pipe(v.union([v.ipv4(), v.ipv6()]), v.check((s) => ipaddr.parse(s).range() === "unicast"))` | Network address modelling is not a better-effect area; the string is the value, checked by the validator plus an IP library |
| `IpUnicastAddressFromString` | interface | `out-of-scope` | Nothing to declare: write `typeof IpUnicastAddressFromString` after `const IpUnicastAddressFromString = v.pipe(v.union([v.ipv4(), v.ipv6()]), v.check((s) => ipaddr.parse(s).range() === "unicast"))`; the value type is `v.InferOutput<typeof IpUnicastAddressFromString>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `IpUnicastAddressFromString` | const | `out-of-scope` | `v.pipe(v.union([v.ipv4(), v.ipv6()]), v.check((s) => ipaddr.parse(s).range() === "unicast"))` | Same line as the plain schema: there is no separate parsed form to convert to |
| `MacUnicastAddress` | interface | `out-of-scope` | Nothing to declare: write `typeof MacUnicastAddress` after `const MacUnicastAddress = v.pipe(v.string(), v.mac48(), v.check((m) => (Number.parseInt(m.slice(0, 2), 16)) & 1) === 0)`; the value type is `v.InferOutput<typeof MacUnicastAddress>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `MacUnicastAddress` | const | `out-of-scope` | `v.pipe(v.string(), v.mac48(), v.check((m) => (Number.parseInt(m.slice(0, 2), 16)) & 1) === 0)` | Network address modelling is not a better-effect area; the string is the value, checked by the validator |
| `MacUnicastAddressFromString` | interface | `out-of-scope` | Nothing to declare: write `typeof MacUnicastAddressFromString` after `const MacUnicastAddressFromString = v.pipe(v.string(), v.mac48(), v.check((m) => (Number.parseInt(m.slice(0, 2), 16)) & 1) === 0)`; the value type is `v.InferOutput<typeof MacUnicastAddressFromString>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `MacUnicastAddressFromString` | const | `out-of-scope` | `v.pipe(v.string(), v.mac48(), v.check((m) => (Number.parseInt(m.slice(0, 2), 16)) & 1) === 0)` | Same line as the plain schema: there is no separate parsed form to convert to |
| `Ipv4BroadcastAddress` | interface | `out-of-scope` | Nothing to declare: write `typeof Ipv4BroadcastAddress` after `const Ipv4BroadcastAddress = v.literal("255.255.255.255")`; the value type is `v.InferOutput<typeof Ipv4BroadcastAddress>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `Ipv4BroadcastAddress` | const | `out-of-scope` | `v.literal("255.255.255.255")` | Network address modelling is not a better-effect area; the string is the value, checked by the validator |
| `Ipv4BroadcastAddressFromString` | interface | `out-of-scope` | Nothing to declare: write `typeof Ipv4BroadcastAddressFromString` after `const Ipv4BroadcastAddressFromString = v.literal("255.255.255.255")`; the value type is `v.InferOutput<typeof Ipv4BroadcastAddressFromString>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `Ipv4BroadcastAddressFromString` | const | `out-of-scope` | `v.literal("255.255.255.255")` | Same line as the plain schema: there is no separate parsed form to convert to |
| `MacBroadcastAddress` | interface | `out-of-scope` | Nothing to declare: write `typeof MacBroadcastAddress` after `const MacBroadcastAddress = v.pipe(v.string(), v.mac48(), v.check((m) => m.toLowerCase()) === "ff:ff:ff:ff:ff:ff")`; the value type is `v.InferOutput<typeof MacBroadcastAddress>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `MacBroadcastAddress` | const | `out-of-scope` | `v.pipe(v.string(), v.mac48(), v.check((m) => m.toLowerCase()) === "ff:ff:ff:ff:ff:ff")` | Network address modelling is not a better-effect area; the string is the value, checked by the validator |
| `MacBroadcastAddressFromString` | interface | `out-of-scope` | Nothing to declare: write `typeof MacBroadcastAddressFromString` after `const MacBroadcastAddressFromString = v.pipe(v.string(), v.mac48(), v.check((m) => m.toLowerCase()) === "ff:ff:ff:ff:ff:ff")`; the value type is `v.InferOutput<typeof MacBroadcastAddressFromString>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `MacBroadcastAddressFromString` | const | `out-of-scope` | `v.pipe(v.string(), v.mac48(), v.check((m) => m.toLowerCase()) === "ff:ff:ff:ff:ff:ff")` | Same line as the plain schema: there is no separate parsed form to convert to |
| `IpLoopbackAddress` | interface | `out-of-scope` | Nothing to declare: write `typeof IpLoopbackAddress` after `const IpLoopbackAddress = v.pipe(v.union([v.ipv4(), v.ipv6()]), v.check((s) => ipaddr.parse(s).range() === "loopback"))`; the value type is `v.InferOutput<typeof IpLoopbackAddress>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `IpLoopbackAddress` | const | `out-of-scope` | `v.pipe(v.union([v.ipv4(), v.ipv6()]), v.check((s) => ipaddr.parse(s).range() === "loopback"))` | Network address modelling is not a better-effect area; the string is the value, checked by the validator plus an IP library |
| `IpLoopbackAddressFromString` | interface | `out-of-scope` | Nothing to declare: write `typeof IpLoopbackAddressFromString` after `const IpLoopbackAddressFromString = v.pipe(v.union([v.ipv4(), v.ipv6()]), v.check((s) => ipaddr.parse(s).range() === "loopback"))`; the value type is `v.InferOutput<typeof IpLoopbackAddressFromString>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `IpLoopbackAddressFromString` | const | `out-of-scope` | `v.pipe(v.union([v.ipv4(), v.ipv6()]), v.check((s) => ipaddr.parse(s).range() === "loopback"))` | Same line as the plain schema: there is no separate parsed form to convert to |
| `IpLinkLocalAddress` | interface | `out-of-scope` | Nothing to declare: write `typeof IpLinkLocalAddress` after `const IpLinkLocalAddress = v.pipe(v.union([v.ipv4(), v.ipv6()]), v.check((s) => ipaddr.parse(s).range() === "linkLocal"))`; the value type is `v.InferOutput<typeof IpLinkLocalAddress>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `IpLinkLocalAddress` | const | `out-of-scope` | `v.pipe(v.union([v.ipv4(), v.ipv6()]), v.check((s) => ipaddr.parse(s).range() === "linkLocal"))` | Network address modelling is not a better-effect area; the string is the value, checked by the validator plus an IP library |
| `IpLinkLocalAddressFromString` | interface | `out-of-scope` | Nothing to declare: write `typeof IpLinkLocalAddressFromString` after `const IpLinkLocalAddressFromString = v.pipe(v.union([v.ipv4(), v.ipv6()]), v.check((s) => ipaddr.parse(s).range() === "linkLocal"))`; the value type is `v.InferOutput<typeof IpLinkLocalAddressFromString>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `IpLinkLocalAddressFromString` | const | `out-of-scope` | `v.pipe(v.union([v.ipv4(), v.ipv6()]), v.check((s) => ipaddr.parse(s).range() === "linkLocal"))` | Same line as the plain schema: there is no separate parsed form to convert to |
| `IpUnspecifiedAddress` | interface | `out-of-scope` | Nothing to declare: write `typeof IpUnspecifiedAddress` after `const IpUnspecifiedAddress = v.picklist(["0.0.0.0", "::"])`; the value type is `v.InferOutput<typeof IpUnspecifiedAddress>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `IpUnspecifiedAddress` | const | `out-of-scope` | `v.picklist(["0.0.0.0", "::"])` | Network address modelling is not a better-effect area; the string is the value, checked by the validator |
| `IpUnspecifiedAddressFromString` | interface | `out-of-scope` | Nothing to declare: write `typeof IpUnspecifiedAddressFromString` after `const IpUnspecifiedAddressFromString = v.picklist(["0.0.0.0", "::"])`; the value type is `v.InferOutput<typeof IpUnspecifiedAddressFromString>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `IpUnspecifiedAddressFromString` | const | `out-of-scope` | `v.picklist(["0.0.0.0", "::"])` | Same line as the plain schema: there is no separate parsed form to convert to |
| `Ipv4PrivateAddress` | interface | `out-of-scope` | Nothing to declare: write `typeof Ipv4PrivateAddress` after `const Ipv4PrivateAddress = v.pipe(v.string(), v.ipv4(), v.check((s) => ipaddr.parse(s).range() === "private"))`; the value type is `v.InferOutput<typeof Ipv4PrivateAddress>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `Ipv4PrivateAddress` | const | `out-of-scope` | `v.pipe(v.string(), v.ipv4(), v.check((s) => ipaddr.parse(s).range() === "private"))` | Network address modelling is not a better-effect area; the string is the value, checked by the validator plus an IP library |
| `Ipv4PrivateAddressFromString` | interface | `out-of-scope` | Nothing to declare: write `typeof Ipv4PrivateAddressFromString` after `const Ipv4PrivateAddressFromString = v.pipe(v.string(), v.ipv4(), v.check((s) => ipaddr.parse(s).range() === "private"))`; the value type is `v.InferOutput<typeof Ipv4PrivateAddressFromString>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `Ipv4PrivateAddressFromString` | const | `out-of-scope` | `v.pipe(v.string(), v.ipv4(), v.check((s) => ipaddr.parse(s).range() === "private"))` | Same line as the plain schema: there is no separate parsed form to convert to |
| `Ipv6UniqueLocalAddress` | interface | `out-of-scope` | Nothing to declare: write `typeof Ipv6UniqueLocalAddress` after `const Ipv6UniqueLocalAddress = v.pipe(v.string(), v.ipv6(), v.check((s) => ipaddr.parse(s).range() === "uniqueLocal"))`; the value type is `v.InferOutput<typeof Ipv6UniqueLocalAddress>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `Ipv6UniqueLocalAddress` | const | `out-of-scope` | `v.pipe(v.string(), v.ipv6(), v.check((s) => ipaddr.parse(s).range() === "uniqueLocal"))` | Network address modelling is not a better-effect area; the string is the value, checked by the validator plus an IP library |
| `Ipv6UniqueLocalAddressFromString` | interface | `out-of-scope` | Nothing to declare: write `typeof Ipv6UniqueLocalAddressFromString` after `const Ipv6UniqueLocalAddressFromString = v.pipe(v.string(), v.ipv6(), v.check((s) => ipaddr.parse(s).range() === "uniqueLocal"))`; the value type is `v.InferOutput<typeof Ipv6UniqueLocalAddressFromString>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `Ipv6UniqueLocalAddressFromString` | const | `out-of-scope` | `v.pipe(v.string(), v.ipv6(), v.check((s) => ipaddr.parse(s).range() === "uniqueLocal"))` | Same line as the plain schema: there is no separate parsed form to convert to |
| `MacLocallyAdministeredAddress` | interface | `out-of-scope` | Nothing to declare: write `typeof MacLocallyAdministeredAddress` after `const MacLocallyAdministeredAddress = v.pipe(v.string(), v.mac48(), v.check((m) => (Number.parseInt(m.slice(0, 2), 16)) & 2) === 2)`; the value type is `v.InferOutput<typeof MacLocallyAdministeredAddress>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `MacLocallyAdministeredAddress` | const | `out-of-scope` | `v.pipe(v.string(), v.mac48(), v.check((m) => (Number.parseInt(m.slice(0, 2), 16)) & 2) === 2)` | Network address modelling is not a better-effect area; the string is the value, checked by the validator |
| `MacLocallyAdministeredAddressFromString` | interface | `out-of-scope` | Nothing to declare: write `typeof MacLocallyAdministeredAddressFromString` after `const MacLocallyAdministeredAddressFromString = v.pipe(v.string(), v.mac48(), v.check((m) => (Number.parseInt(m.slice(0, 2), 16)) & 2) === 2)`; the value type is `v.InferOutput<typeof MacLocallyAdministeredAddressFromString>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `MacLocallyAdministeredAddressFromString` | const | `out-of-scope` | `v.pipe(v.string(), v.mac48(), v.check((m) => (Number.parseInt(m.slice(0, 2), 16)) & 2) === 2)` | Same line as the plain schema: there is no separate parsed form to convert to |
| `MacUniversallyAdministeredAddress` | interface | `out-of-scope` | Nothing to declare: write `typeof MacUniversallyAdministeredAddress` after `const MacUniversallyAdministeredAddress = v.pipe(v.string(), v.mac48(), v.check((m) => (Number.parseInt(m.slice(0, 2), 16)) & 2) === 0)`; the value type is `v.InferOutput<typeof MacUniversallyAdministeredAddress>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `MacUniversallyAdministeredAddress` | const | `out-of-scope` | `v.pipe(v.string(), v.mac48(), v.check((m) => (Number.parseInt(m.slice(0, 2), 16)) & 2) === 0)` | Network address modelling is not a better-effect area; the string is the value, checked by the validator |
| `MacUniversallyAdministeredAddressFromString` | interface | `out-of-scope` | Nothing to declare: write `typeof MacUniversallyAdministeredAddressFromString` after `const MacUniversallyAdministeredAddressFromString = v.pipe(v.string(), v.mac48(), v.check((m) => (Number.parseInt(m.slice(0, 2), 16)) & 2) === 0)`; the value type is `v.InferOutput<typeof MacUniversallyAdministeredAddressFromString>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `MacUniversallyAdministeredAddressFromString` | const | `out-of-scope` | `v.pipe(v.string(), v.mac48(), v.check((m) => (Number.parseInt(m.slice(0, 2), 16)) & 2) === 0)` | Same line as the plain schema: there is no separate parsed form to convert to |
| `Ipv4Interface` | interface | `out-of-scope` | Nothing to declare: write `typeof Ipv4Interface` after `const Ipv4Interface = v.pipe(v.string(), v.regex(/^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\/(?:3[0-2]|[12]?\d)$/))`; the value type is `v.InferOutput<typeof Ipv4Interface>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `Ipv4Interface` | const | `out-of-scope` | `v.pipe(v.string(), v.regex(/^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\/(?:3[0-2]|[12]?\d)$/))` | Network address modelling is not a better-effect area; the string is the value, checked by the validator |
| `Ipv4InterfaceFromString` | interface | `out-of-scope` | Nothing to declare: write `typeof Ipv4InterfaceFromString` after `const Ipv4InterfaceFromString = v.pipe(v.string(), v.regex(/^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\/(?:3[0-2]|[12]?\d)$/))`; the value type is `v.InferOutput<typeof Ipv4InterfaceFromString>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `Ipv4InterfaceFromString` | const | `out-of-scope` | `v.pipe(v.string(), v.regex(/^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\/(?:3[0-2]|[12]?\d)$/))` | Same line as the plain schema: there is no separate parsed form to convert to |
| `Ipv6Interface` | interface | `out-of-scope` | Nothing to declare: write `typeof Ipv6Interface` after `const Ipv6Interface = v.pipe(v.string(), v.check((s) => { const [ip, bits = ''] = s.split('/'); return v.is(v.pipe(v.string(), v.ipv6()), ip) && /^(?:12[0-8]|1[01]\d|\d?\d)$/.test(bits); }))`; the value type is `v.InferOutput<typeof Ipv6Interface>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `Ipv6Interface` | const | `out-of-scope` | `v.pipe(v.string(), v.check((s) => { const [ip, bits = ''] = s.split('/'); return v.is(v.pipe(v.string(), v.ipv6()), ip) && /^(?:12[0-8]|1[01]\d|\d?\d)$/.test(bits); }))` | Network address modelling is not a better-effect area; the string is the value, checked by the validator |
| `Ipv6InterfaceFromString` | interface | `out-of-scope` | Nothing to declare: write `typeof Ipv6InterfaceFromString` after `const Ipv6InterfaceFromString = v.pipe(v.string(), v.check((s) => { const [ip, bits = ''] = s.split('/'); return v.is(v.pipe(v.string(), v.ipv6()), ip) && /^(?:12[0-8]|1[01]\d|\d?\d)$/.test(bits); }))`; the value type is `v.InferOutput<typeof Ipv6InterfaceFromString>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `Ipv6InterfaceFromString` | const | `out-of-scope` | `v.pipe(v.string(), v.check((s) => { const [ip, bits = ''] = s.split('/'); return v.is(v.pipe(v.string(), v.ipv6()), ip) && /^(?:12[0-8]|1[01]\d|\d?\d)$/.test(bits); }))` | Same line as the plain schema: there is no separate parsed form to convert to |
| `IpInterface` | interface | `out-of-scope` | Nothing to declare: write `typeof IpInterface` after `const IpInterface = v.union([v.pipe(v.string(), v.regex(/^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\/(?:3[0-2]|[12]?\d)$/)), v.pipe(v.string(), v.check((s) => { const [ip, bits = ''] = s.split('/'); return v.is(v.pipe(v.string(), v.ipv6()), ip) && /^(?:12[0-8]|1[01]\d|\d?\d)$/.test(bits); }))])`; the value type is `v.InferOutput<typeof IpInterface>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `IpInterface` | const | `out-of-scope` | `v.union([v.pipe(v.string(), v.regex(/^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\/(?:3[0-2]|[12]?\d)$/)), v.pipe(v.string(), v.check((s) => { const [ip, bits = ''] = s.split('/'); return v.is(v.pipe(v.string(), v.ipv6()), ip) && /^(?:12[0-8]|1[01]\d|\d?\d)$/.test(bits); }))])` | Network address modelling is not a better-effect area; the string is the value, checked by the validator |
| `IpInterfaceFromString` | interface | `out-of-scope` | Nothing to declare: write `typeof IpInterfaceFromString` after `const IpInterfaceFromString = v.union([v.pipe(v.string(), v.regex(/^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\/(?:3[0-2]|[12]?\d)$/)), v.pipe(v.string(), v.check((s) => { const [ip, bits = ''] = s.split('/'); return v.is(v.pipe(v.string(), v.ipv6()), ip) && /^(?:12[0-8]|1[01]\d|\d?\d)$/.test(bits); }))])`; the value type is `v.InferOutput<typeof IpInterfaceFromString>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `IpInterfaceFromString` | const | `out-of-scope` | `v.union([v.pipe(v.string(), v.regex(/^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\/(?:3[0-2]|[12]?\d)$/)), v.pipe(v.string(), v.check((s) => { const [ip, bits = ''] = s.split('/'); return v.is(v.pipe(v.string(), v.ipv6()), ip) && /^(?:12[0-8]|1[01]\d|\d?\d)$/.test(bits); }))])` | Same line as the plain schema: there is no separate parsed form to convert to |
| `Ipv4Network` | interface | `out-of-scope` | Nothing to declare: write `typeof Ipv4Network` after `const Ipv4Network = v.pipe(v.string(), v.regex(/^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\/(?:3[0-2]|[12]?\d)$/)).refine((c) => ipaddr.IPv4.networkAddressFromCIDR(c).toString() === c.split("/")[0], "host bits set")`; the value type is `v.InferOutput<typeof Ipv4Network>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `Ipv4Network` | const | `out-of-scope` | `v.pipe(v.string(), v.regex(/^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\/(?:3[0-2]|[12]?\d)$/)).refine((c) => ipaddr.IPv4.networkAddressFromCIDR(c).toString() === c.split("/")[0], "host bits set")` | Network address modelling is not a better-effect area; the string is the value, checked by the validator plus an IP library |
| `Ipv4NetworkFromString` | interface | `out-of-scope` | Nothing to declare: write `typeof Ipv4NetworkFromString` after `const Ipv4NetworkFromString = v.pipe(v.string(), v.regex(/^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\/(?:3[0-2]|[12]?\d)$/)).refine((c) => ipaddr.IPv4.networkAddressFromCIDR(c).toString() === c.split("/")[0], "host bits set")`; the value type is `v.InferOutput<typeof Ipv4NetworkFromString>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `Ipv4NetworkFromString` | const | `out-of-scope` | `v.pipe(v.string(), v.regex(/^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\/(?:3[0-2]|[12]?\d)$/)).refine((c) => ipaddr.IPv4.networkAddressFromCIDR(c).toString() === c.split("/")[0], "host bits set")` | Same line as the plain schema: there is no separate parsed form to convert to |
| `Ipv6Network` | interface | `out-of-scope` | Nothing to declare: write `typeof Ipv6Network` after `const Ipv6Network = v.pipe(v.string(), v.check((s) => { const [ip, bits = ''] = s.split('/'); return v.is(v.pipe(v.string(), v.ipv6()), ip) && /^(?:12[0-8]|1[01]\d|\d?\d)$/.test(bits); })).refine((c) => ipaddr.IPv6.networkAddressFromCIDR(c).toString() === ipaddr.parse(c.split("/")[0]).toString(), "host bits set")`; the value type is `v.InferOutput<typeof Ipv6Network>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `Ipv6Network` | const | `out-of-scope` | `v.pipe(v.string(), v.check((s) => { const [ip, bits = ''] = s.split('/'); return v.is(v.pipe(v.string(), v.ipv6()), ip) && /^(?:12[0-8]|1[01]\d|\d?\d)$/.test(bits); })).refine((c) => ipaddr.IPv6.networkAddressFromCIDR(c).toString() === ipaddr.parse(c.split("/")[0]).toString(), "host bits set")` | Network address modelling is not a better-effect area; the string is the value, checked by the validator plus an IP library |
| `Ipv6NetworkFromString` | interface | `out-of-scope` | Nothing to declare: write `typeof Ipv6NetworkFromString` after `const Ipv6NetworkFromString = v.pipe(v.string(), v.check((s) => { const [ip, bits = ''] = s.split('/'); return v.is(v.pipe(v.string(), v.ipv6()), ip) && /^(?:12[0-8]|1[01]\d|\d?\d)$/.test(bits); })).refine((c) => ipaddr.IPv6.networkAddressFromCIDR(c).toString() === ipaddr.parse(c.split("/")[0]).toString(), "host bits set")`; the value type is `v.InferOutput<typeof Ipv6NetworkFromString>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `Ipv6NetworkFromString` | const | `out-of-scope` | `v.pipe(v.string(), v.check((s) => { const [ip, bits = ''] = s.split('/'); return v.is(v.pipe(v.string(), v.ipv6()), ip) && /^(?:12[0-8]|1[01]\d|\d?\d)$/.test(bits); })).refine((c) => ipaddr.IPv6.networkAddressFromCIDR(c).toString() === ipaddr.parse(c.split("/")[0]).toString(), "host bits set")` | Same line as the plain schema: there is no separate parsed form to convert to |
| `IpNetwork` | interface | `out-of-scope` | Nothing to declare: write `typeof IpNetwork` after `const IpNetwork = v.pipe(v.union([v.pipe(v.string(), v.regex(/^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\/(?:3[0-2]|[12]?\d)$/)), v.pipe(v.string(), v.check((s) => { const [ip, bits = ''] = s.split('/'); return v.is(v.pipe(v.string(), v.ipv6()), ip) && /^(?:12[0-8]|1[01]\d|\d?\d)$/.test(bits); }))]), v.check((c) => { const [addr, len] = ipaddr.parseCIDR(c); return addr.toString() === (addr.kind() === "ipv4" ? ipaddr.IPv4 : ipaddr.IPv6).networkAddressFromCIDR(addr + "/" + len).toString(); }))`; the value type is `v.InferOutput<typeof IpNetwork>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `IpNetwork` | const | `out-of-scope` | `v.pipe(v.union([v.pipe(v.string(), v.regex(/^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\/(?:3[0-2]|[12]?\d)$/)), v.pipe(v.string(), v.check((s) => { const [ip, bits = ''] = s.split('/'); return v.is(v.pipe(v.string(), v.ipv6()), ip) && /^(?:12[0-8]|1[01]\d|\d?\d)$/.test(bits); }))]), v.check((c) => { const [addr, len] = ipaddr.parseCIDR(c); return addr.toString() === (addr.kind() === "ipv4" ? ipaddr.IPv4 : ipaddr.IPv6).networkAddressFromCIDR(addr + "/" + len).toString(); }))` | Network address modelling is not a better-effect area; the string is the value, checked by the validator plus an IP library |
| `IpNetworkFromString` | interface | `out-of-scope` | Nothing to declare: write `typeof IpNetworkFromString` after `const IpNetworkFromString = v.pipe(v.union([v.pipe(v.string(), v.regex(/^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\/(?:3[0-2]|[12]?\d)$/)), v.pipe(v.string(), v.check((s) => { const [ip, bits = ''] = s.split('/'); return v.is(v.pipe(v.string(), v.ipv6()), ip) && /^(?:12[0-8]|1[01]\d|\d?\d)$/.test(bits); }))]), v.check((c) => { const [addr, len] = ipaddr.parseCIDR(c); return addr.toString() === (addr.kind() === "ipv4" ? ipaddr.IPv4 : ipaddr.IPv6).networkAddressFromCIDR(addr + "/" + len).toString(); }))`; the value type is `v.InferOutput<typeof IpNetworkFromString>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `IpNetworkFromString` | const | `out-of-scope` | `v.pipe(v.union([v.pipe(v.string(), v.regex(/^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\/(?:3[0-2]|[12]?\d)$/)), v.pipe(v.string(), v.check((s) => { const [ip, bits = ''] = s.split('/'); return v.is(v.pipe(v.string(), v.ipv6()), ip) && /^(?:12[0-8]|1[01]\d|\d?\d)$/.test(bits); }))]), v.check((c) => { const [addr, len] = ipaddr.parseCIDR(c); return addr.toString() === (addr.kind() === "ipv4" ? ipaddr.IPv4 : ipaddr.IPv6).networkAddressFromCIDR(addr + "/" + len).toString(); }))` | Same line as the plain schema: there is no separate parsed form to convert to |
| `InetAddressV4` | interface | `out-of-scope` | Nothing to declare: write `typeof InetAddressV4` after `const InetAddressV4 = v.object({ address: v.ipv4(), port: v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(65_535)) })`; the value type is `v.InferOutput<typeof InetAddressV4>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `InetAddressV4` | const | `out-of-scope` | `v.object({ address: v.ipv4(), port: v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(65_535)) })` | Network address modelling is not a better-effect area |
| `InetAddressV6` | interface | `out-of-scope` | Nothing to declare: write `typeof InetAddressV6` after `const InetAddressV6 = v.object({ address: v.ipv6(), port: v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(65_535)) })`; the value type is `v.InferOutput<typeof InetAddressV6>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `InetAddressV6` | const | `out-of-scope` | `v.object({ address: v.ipv6(), port: v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(65_535)) })` | Same |
| `InetAddress` | interface | `out-of-scope` | Nothing to declare: write `typeof InetAddress` after `const InetAddress = v.object({ address: v.union([v.ipv4(), v.ipv6()]), port: v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(65_535)) })`; the value type is `v.InferOutput<typeof InetAddress>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `InetAddress` | const | `out-of-scope` | `v.object({ address: v.union([v.ipv4(), v.ipv6()]), port: v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(65_535)) })` | Same |
| `InetAddressFromString` | interface | `out-of-scope` | Nothing to declare: write `typeof InetAddressFromString` after `const InetAddressFromString = v.pipe(v.string(), v.transform((s) => { const u = new URL("tcp://" + s); return { host: u.hostname, port: Number(u.port) }; }))`; the value type is `v.InferOutput<typeof InetAddressFromString>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `InetAddressFromString` | const | `out-of-scope` | `v.pipe(v.string(), v.transform((s) => { const u = new URL("tcp://" + s); return { host: u.hostname, port: Number(u.port) }; }))` | `URL` already knows how to split `host:port`, including bracketed IPv6 |
| `UnixPathAddress` | interface | `out-of-scope` | Nothing to declare: write `typeof UnixPathAddress` after `const UnixPathAddress = v.pipe(v.string(), v.startsWith("/"))`; the value type is `v.InferOutput<typeof UnixPathAddress>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `UnixPathAddress` | const | `out-of-scope` | `v.pipe(v.string(), v.startsWith("/"))` | Network address modelling is not a better-effect area; the string is the value, checked by the validator |
| `UnixPathAddressFromString` | interface | `out-of-scope` | Nothing to declare: write `typeof UnixPathAddressFromString` after `const UnixPathAddressFromString = v.pipe(v.string(), v.startsWith("/"))`; the value type is `v.InferOutput<typeof UnixPathAddressFromString>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `UnixPathAddressFromString` | const | `out-of-scope` | `v.pipe(v.string(), v.startsWith("/"))` | Same line as the plain schema: there is no separate parsed form to convert to |
| `SocketAddress` | interface | `out-of-scope` | Nothing to declare: write `typeof SocketAddress` after `const SocketAddress = v.union([v.object({ address: v.string(), port: v.pipe(v.number(), v.integer()) }), v.object({ path: v.pipe(v.string(), v.startsWith("/")) })])`; the value type is `v.InferOutput<typeof SocketAddress>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `SocketAddress` | const | `out-of-scope` | `v.union([v.object({ address: v.string(), port: v.pipe(v.number(), v.integer()) }), v.object({ path: v.pipe(v.string(), v.startsWith("/")) })])` | Mirrors what `net.connect` accepts |
| `DomainName` | interface | `out-of-scope` | Nothing to declare: write `typeof DomainName` after `const DomainName = v.pipe(v.string(), v.domain())`; the value type is `v.InferOutput<typeof DomainName>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `DomainName` | const | `out-of-scope` | `v.pipe(v.string(), v.domain())` | Network address modelling is not a better-effect area; the string is the value, checked by the validator |
| `DomainNameFromString` | interface | `out-of-scope` | Nothing to declare: write `typeof DomainNameFromString` after `const DomainNameFromString = v.pipe(v.string(), v.domain())`; the value type is `v.InferOutput<typeof DomainNameFromString>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `DomainNameFromString` | const | `out-of-scope` | `v.pipe(v.string(), v.domain())` | Same line as the plain schema: there is no separate parsed form to convert to |
| `ScopedIpv6Literal` | interface | `out-of-scope` | Nothing to declare: write `typeof ScopedIpv6Literal` after `const ScopedIpv6Literal = v.pipe(v.string(), v.regex(/^[0-9a-f:]+%[\w.-]+$/i))`; the value type is `v.InferOutput<typeof ScopedIpv6Literal>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `ScopedIpv6Literal` | const | `out-of-scope` | `v.pipe(v.string(), v.regex(/^[0-9a-f:]+%[\w.-]+$/i))` | Network address modelling is not a better-effect area; the string is the value, checked by the validator |
| `ScopedIpv6LiteralFromString` | interface | `out-of-scope` | Nothing to declare: write `typeof ScopedIpv6LiteralFromString` after `const ScopedIpv6LiteralFromString = v.pipe(v.string(), v.regex(/^[0-9a-f:]+%[\w.-]+$/i))`; the value type is `v.InferOutput<typeof ScopedIpv6LiteralFromString>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `ScopedIpv6LiteralFromString` | const | `out-of-scope` | `v.pipe(v.string(), v.regex(/^[0-9a-f:]+%[\w.-]+$/i))` | Same line as the plain schema: there is no separate parsed form to convert to |
| `Host` | interface | `out-of-scope` | Nothing to declare: write `typeof Host` after `const Host = v.union([v.pipe(v.string(), v.domain()), v.ipv4(), v.ipv6()])`; the value type is `v.InferOutput<typeof Host>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `Host` | const | `out-of-scope` | `v.union([v.pipe(v.string(), v.domain()), v.ipv4(), v.ipv6()])` | Network address modelling is not a better-effect area; the string is the value, checked by the validator |
| `HostFromString` | interface | `out-of-scope` | Nothing to declare: write `typeof HostFromString` after `const HostFromString = v.union([v.pipe(v.string(), v.domain()), v.ipv4(), v.ipv6()])`; the value type is `v.InferOutput<typeof HostFromString>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `HostFromString` | const | `out-of-scope` | `v.union([v.pipe(v.string(), v.domain()), v.ipv4(), v.ipv6()])` | Same line as the plain schema: there is no separate parsed form to convert to |
| `HostPort` | interface | `out-of-scope` | Nothing to declare: write `typeof HostPort` after `const HostPort = v.object({ host: v.union([v.pipe(v.string(), v.domain()), v.ipv4(), v.ipv6()]), port: v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(65_535)) })`; the value type is `v.InferOutput<typeof HostPort>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `HostPort` | const | `out-of-scope` | `v.object({ host: v.union([v.pipe(v.string(), v.domain()), v.ipv4(), v.ipv6()]), port: v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(65_535)) })` | Network address modelling is not a better-effect area |
| `HostPortFromString` | interface | `out-of-scope` | Nothing to declare: write `typeof HostPortFromString` after `const HostPortFromString = v.pipe(v.string(), v.transform((s) => { const u = new URL("tcp://" + s); return { host: u.hostname, port: Number(u.port) }; }))`; the value type is `v.InferOutput<typeof HostPortFromString>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `HostPortFromString` | const | `out-of-scope` | `v.pipe(v.string(), v.transform((s) => { const u = new URL("tcp://" + s); return { host: u.hostname, port: Number(u.port) }; }))` | `URL` already knows how to split `host:port`, including bracketed IPv6 |
| `Port` | interface | `not-needed` | Nothing to declare: write `typeof Port` after `const Port = v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(65_535))`; the value type is `v.InferOutput<typeof Port>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `Port` | const | `standard` | `v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(65_535))` |  |
| `Duration` | interface | `not-needed` | Nothing to declare: write `typeof Duration` after `const Duration = v.pipe(v.number(), v.minValue(0))`; the value type is `v.InferOutput<typeof Duration>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `Duration` | const | `standard` | `v.pipe(v.number(), v.minValue(0))` | Durations are milliseconds as `number` (Q-C08-06) |
| `DurationFromString` | interface | `not-needed` | Nothing to declare: write `typeof DurationFromString` after `const DurationFromString = v.pipe(v.string(), v.transform((s) => ms(s)))`; the value type is `v.InferOutput<typeof DurationFromString>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `DurationFromString` | const | `standard` | `v.pipe(v.string(), v.transform((s) => ms(s)))` | `ms("5s")` from a tiny parser library, or your own regex |
| `DurationFromNanos` | interface | `not-needed` | Nothing to declare: write `typeof DurationFromNanos` after `const DurationFromNanos = v.pipe(v.bigint(), v.transform((ns) => Number(ns / 1_000_000n)))`; the value type is `v.InferOutput<typeof DurationFromNanos>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `DurationFromNanos` | const | `standard` | `v.pipe(v.bigint(), v.transform((ns) => Number(ns / 1_000_000n)))` |  |
| `DurationFromMillis` | interface | `not-needed` | Nothing to declare: write `typeof DurationFromMillis` after `const DurationFromMillis = v.pipe(v.number(), v.minValue(0))`; the value type is `v.InferOutput<typeof DurationFromMillis>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `DurationFromMillis` | const | `standard` | `v.pipe(v.number(), v.minValue(0))` | Durations are milliseconds as `number` (Q-C08-06) |
| `DurationFromIsoString` | interface | `not-needed` | Nothing to declare: write `typeof DurationFromIsoString` after `const DurationFromIsoString = v.pipe(v.string(), v.regex(/^-?P(?!$)(\d+Y)?(\d+M)?(\d+W)?(\d+D)?(T(?!$)(\d+H)?(\d+M)?(\d+(\.\d+)?S)?)?$/))`; the value type is `v.InferOutput<typeof DurationFromIsoString>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `DurationFromIsoString` | const | `standard` | `v.pipe(v.string(), v.regex(/^-?P(?!$)(\d+Y)?(\d+M)?(\d+W)?(\d+D)?(T(?!$)(\d+H)?(\d+M)?(\d+(\.\d+)?S)?)?$/))` | Then `Temporal.Duration.from(s)` in application code if you need arithmetic Node 24 (C-02; floor is Node ≥ 24, DL-36): no native `Temporal`; use ms numbers and `Date`, or opt in to `temporal-polyfill`. |
| `DnsRecordType` | interface | `out-of-scope` | Nothing to declare: write `typeof DnsRecordType` after `const DnsRecordType = v.picklist(["A", "AAAA", "CAA", "CNAME", "MX", "NAPTR", "NS", "PTR", "SOA", "SRV", "TLSA", "TXT"])`; the value type is `v.InferOutput<typeof DnsRecordType>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `DnsRecordType` | const | `out-of-scope` | `v.picklist(["A", "AAAA", "CAA", "CNAME", "MX", "NAPTR", "NS", "PTR", "SOA", "SRV", "TLSA", "TXT"])` | DNS is not a better-effect area; field names follow `node:dns/promises` `resolveAny()` so the schema matches what the platform returns |
| `DnsARecord` | interface | `out-of-scope` | Nothing to declare: write `typeof DnsARecord` after `const DnsARecord = v.object({ type: v.literal("A"), address: v.ipv4(), ttl: v.number() })`; the value type is `v.InferOutput<typeof DnsARecord>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `DnsARecord` | const | `out-of-scope` | `v.object({ type: v.literal("A"), address: v.ipv4(), ttl: v.number() })` | DNS is not a better-effect area; field names follow `node:dns/promises` `resolveAny()` so the schema matches what the platform returns |
| `DnsAaaaRecord` | interface | `out-of-scope` | Nothing to declare: write `typeof DnsAaaaRecord` after `const DnsAaaaRecord = v.object({ type: v.literal("AAAA"), address: v.ipv6(), ttl: v.number() })`; the value type is `v.InferOutput<typeof DnsAaaaRecord>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `DnsAaaaRecord` | const | `out-of-scope` | `v.object({ type: v.literal("AAAA"), address: v.ipv6(), ttl: v.number() })` | DNS is not a better-effect area; field names follow `node:dns/promises` `resolveAny()` so the schema matches what the platform returns |
| `DnsCaaRecord` | interface | `out-of-scope` | Nothing to declare: write `typeof DnsCaaRecord` after `const DnsCaaRecord = v.object({ type: v.literal("CAA"), critical: v.number(), issue: v.optional(v.string()), issuewild: v.optional(v.string()) })`; the value type is `v.InferOutput<typeof DnsCaaRecord>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `DnsCaaRecord` | const | `out-of-scope` | `v.object({ type: v.literal("CAA"), critical: v.number(), issue: v.optional(v.string()), issuewild: v.optional(v.string()) })` | DNS is not a better-effect area; field names follow `node:dns/promises` `resolveAny()` so the schema matches what the platform returns |
| `DnsCnameRecord` | interface | `out-of-scope` | Nothing to declare: write `typeof DnsCnameRecord` after `const DnsCnameRecord = v.object({ type: v.literal("CNAME"), value: v.pipe(v.string(), v.domain()) })`; the value type is `v.InferOutput<typeof DnsCnameRecord>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `DnsCnameRecord` | const | `out-of-scope` | `v.object({ type: v.literal("CNAME"), value: v.pipe(v.string(), v.domain()) })` | DNS is not a better-effect area; field names follow `node:dns/promises` `resolveAny()` so the schema matches what the platform returns |
| `DnsMxRecord` | interface | `out-of-scope` | Nothing to declare: write `typeof DnsMxRecord` after `const DnsMxRecord = v.object({ type: v.literal("MX"), exchange: v.pipe(v.string(), v.domain()), priority: v.pipe(v.number(), v.integer()) })`; the value type is `v.InferOutput<typeof DnsMxRecord>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `DnsMxRecord` | const | `out-of-scope` | `v.object({ type: v.literal("MX"), exchange: v.pipe(v.string(), v.domain()), priority: v.pipe(v.number(), v.integer()) })` | DNS is not a better-effect area; field names follow `node:dns/promises` `resolveAny()` so the schema matches what the platform returns |
| `DnsNaptrRecord` | interface | `out-of-scope` | Nothing to declare: write `typeof DnsNaptrRecord` after `const DnsNaptrRecord = v.object({ type: v.literal("NAPTR"), flags: v.string(), service: v.string(), regexp: v.string(), replacement: v.string(), order: v.number(), preference: v.number() })`; the value type is `v.InferOutput<typeof DnsNaptrRecord>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `DnsNaptrRecord` | const | `out-of-scope` | `v.object({ type: v.literal("NAPTR"), flags: v.string(), service: v.string(), regexp: v.string(), replacement: v.string(), order: v.number(), preference: v.number() })` | DNS is not a better-effect area; field names follow `node:dns/promises` `resolveAny()` so the schema matches what the platform returns |
| `DnsNsRecord` | interface | `out-of-scope` | Nothing to declare: write `typeof DnsNsRecord` after `const DnsNsRecord = v.object({ type: v.literal("NS"), value: v.pipe(v.string(), v.domain()) })`; the value type is `v.InferOutput<typeof DnsNsRecord>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `DnsNsRecord` | const | `out-of-scope` | `v.object({ type: v.literal("NS"), value: v.pipe(v.string(), v.domain()) })` | DNS is not a better-effect area; field names follow `node:dns/promises` `resolveAny()` so the schema matches what the platform returns |
| `DnsPtrRecord` | interface | `out-of-scope` | Nothing to declare: write `typeof DnsPtrRecord` after `const DnsPtrRecord = v.object({ type: v.literal("PTR"), value: v.pipe(v.string(), v.domain()) })`; the value type is `v.InferOutput<typeof DnsPtrRecord>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `DnsPtrRecord` | const | `out-of-scope` | `v.object({ type: v.literal("PTR"), value: v.pipe(v.string(), v.domain()) })` | DNS is not a better-effect area; field names follow `node:dns/promises` `resolveAny()` so the schema matches what the platform returns |
| `DnsSoaRecord` | interface | `out-of-scope` | Nothing to declare: write `typeof DnsSoaRecord` after `const DnsSoaRecord = v.object({ type: v.literal("SOA"), nsname: v.string(), hostmaster: v.string(), serial: v.number(), refresh: v.number(), retry: v.number(), expire: v.number(), minttl: v.number() })`; the value type is `v.InferOutput<typeof DnsSoaRecord>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `DnsSoaRecord` | const | `out-of-scope` | `v.object({ type: v.literal("SOA"), nsname: v.string(), hostmaster: v.string(), serial: v.number(), refresh: v.number(), retry: v.number(), expire: v.number(), minttl: v.number() })` | DNS is not a better-effect area; field names follow `node:dns/promises` `resolveAny()` so the schema matches what the platform returns |
| `DnsSrvRecord` | interface | `out-of-scope` | Nothing to declare: write `typeof DnsSrvRecord` after `const DnsSrvRecord = v.object({ type: v.literal("SRV"), name: v.pipe(v.string(), v.domain()), port: v.pipe(v.number(), v.integer()), priority: v.number(), weight: v.number() })`; the value type is `v.InferOutput<typeof DnsSrvRecord>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `DnsSrvRecord` | const | `out-of-scope` | `v.object({ type: v.literal("SRV"), name: v.pipe(v.string(), v.domain()), port: v.pipe(v.number(), v.integer()), priority: v.number(), weight: v.number() })` | DNS is not a better-effect area; field names follow `node:dns/promises` `resolveAny()` so the schema matches what the platform returns |
| `DnsTlsaRecord` | interface | `out-of-scope` | Nothing to declare: write `typeof DnsTlsaRecord` after `const DnsTlsaRecord = v.object({ type: v.literal("TLSA"), certUsage: v.number(), selector: v.number(), match: v.number(), data: v.instance(ArrayBuffer) })`; the value type is `v.InferOutput<typeof DnsTlsaRecord>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `DnsTlsaRecord` | const | `out-of-scope` | `v.object({ type: v.literal("TLSA"), certUsage: v.number(), selector: v.number(), match: v.number(), data: v.instance(ArrayBuffer) })` | DNS is not a better-effect area; field names follow `node:dns/promises` `resolveAny()` so the schema matches what the platform returns |
| `DnsTxtRecord` | interface | `out-of-scope` | Nothing to declare: write `typeof DnsTxtRecord` after `const DnsTxtRecord = v.object({ type: v.literal("TXT"), entries: v.array(v.string()) })`; the value type is `v.InferOutput<typeof DnsTxtRecord>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `DnsTxtRecord` | const | `out-of-scope` | `v.object({ type: v.literal("TXT"), entries: v.array(v.string()) })` | DNS is not a better-effect area; field names follow `node:dns/promises` `resolveAny()` so the schema matches what the platform returns |
| `DnsRecord` | interface | `out-of-scope` | Nothing to declare: write `typeof DnsRecord` after `const DnsRecord = v.variant("type", [DnsARecord, DnsAaaaRecord, DnsMxRecord, DnsTxtRecord /* … */])`; the value type is `v.InferOutput<typeof DnsRecord>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `DnsRecord` | const | `out-of-scope` | `v.variant("type", [DnsARecord, DnsAaaaRecord, DnsMxRecord, DnsTxtRecord /* … */])` | DNS is not a better-effect area; field names follow `node:dns/promises` `resolveAny()` so the schema matches what the platform returns |
| `MacKey` | interface | `out-of-scope` | Nothing to declare: write `typeof MacKey` after `const MacKey = v.custom<CryptoKey>((k) => k instanceof CryptoKey && k.algorithm.name === "HMAC")`; the value type is `v.InferOutput<typeof MacKey>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `MacKey` | const | `out-of-scope` | `v.custom<CryptoKey>((k) => k instanceof CryptoKey && k.algorithm.name === "HMAC")` | Key handling is Web Crypto, not a better-effect area |
| `MacKeyFromBytes` | const | `out-of-scope` | `const key = await crypto.subtle.importKey("raw", bytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"])` | Import is async and can reject: lift with `airlock({ classify: (cause) => new BadKey({ cause }) })(() => crypto.subtle.importKey(…))` |
| `MacKeyFromFormat` | const | `out-of-scope` | `const key = await crypto.subtle.importKey("jwk", material, { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"])` | Formats are the Web Crypto ones: `"raw"`, `"jwk"`, `"spki"`, `"pkcs8"` |
| `AeadKey` | interface | `out-of-scope` | Nothing to declare: write `typeof AeadKey` after `const AeadKey = v.custom<CryptoKey>((k) => k instanceof CryptoKey && k.algorithm.name === "AES-GCM")`; the value type is `v.InferOutput<typeof AeadKey>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `AeadKey` | const | `out-of-scope` | `v.custom<CryptoKey>((k) => k instanceof CryptoKey && k.algorithm.name === "AES-GCM")` | Key handling is Web Crypto, not a better-effect area |
| `AeadKeyFromBytes` | const | `out-of-scope` | `const key = await crypto.subtle.importKey("raw", bytes, "AES-GCM", false, ["encrypt", "decrypt"])` | Import is async and can reject: lift with `airlock({ classify: (cause) => new BadKey({ cause }) })(() => crypto.subtle.importKey(…))` |
| `AeadKeyFromFormat` | const | `out-of-scope` | `const key = await crypto.subtle.importKey("jwk", material, "AES-GCM", false, ["encrypt", "decrypt"])` | Formats are the Web Crypto ones: `"raw"`, `"jwk"`, `"spki"`, `"pkcs8"` |
| `CipherKey` | interface | `out-of-scope` | Nothing to declare: write `typeof CipherKey` after `const CipherKey = v.custom<CryptoKey>((k) => k instanceof CryptoKey && k.algorithm.name === "AES-CBC")`; the value type is `v.InferOutput<typeof CipherKey>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `CipherKey` | const | `out-of-scope` | `v.custom<CryptoKey>((k) => k instanceof CryptoKey && k.algorithm.name === "AES-CBC")` | Key handling is Web Crypto, not a better-effect area |
| `CipherKeyFromBytes` | const | `out-of-scope` | `const key = await crypto.subtle.importKey("raw", bytes, "AES-CBC", false, ["encrypt", "decrypt"])` | Import is async and can reject: lift with `airlock({ classify: (cause) => new BadKey({ cause }) })(() => crypto.subtle.importKey(…))` |
| `CipherKeyFromFormat` | const | `out-of-scope` | `const key = await crypto.subtle.importKey("jwk", material, "AES-CBC", false, ["encrypt", "decrypt"])` | Formats are the Web Crypto ones: `"raw"`, `"jwk"`, `"spki"`, `"pkcs8"` |
| `SignaturePublicKey` | interface | `out-of-scope` | Nothing to declare: write `typeof SignaturePublicKey` after `const SignaturePublicKey = v.custom<CryptoKey>((k) => k instanceof CryptoKey && k.algorithm.name === "Ed25519")`; the value type is `v.InferOutput<typeof SignaturePublicKey>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `SignaturePublicKey` | const | `out-of-scope` | `v.custom<CryptoKey>((k) => k instanceof CryptoKey && k.algorithm.name === "Ed25519")` | Key handling is Web Crypto, not a better-effect area |
| `SignaturePublicKeyFromBytes` | const | `out-of-scope` | `const key = await crypto.subtle.importKey("raw", bytes, "Ed25519", true, ["verify"])` | Import is async and can reject: lift with `airlock({ classify: (cause) => new BadKey({ cause }) })(() => crypto.subtle.importKey(…))` |
| `SignaturePublicKeyFromFormat` | const | `out-of-scope` | `const key = await crypto.subtle.importKey("spki", material, "Ed25519", true, ["verify"])` | Formats are the Web Crypto ones: `"raw"`, `"jwk"`, `"spki"`, `"pkcs8"` |
| `SignaturePrivateKey` | interface | `out-of-scope` | Nothing to declare: write `typeof SignaturePrivateKey` after `const SignaturePrivateKey = v.custom<CryptoKey>((k) => k instanceof CryptoKey && k.algorithm.name === "Ed25519")`; the value type is `v.InferOutput<typeof SignaturePrivateKey>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `SignaturePrivateKey` | const | `out-of-scope` | `v.custom<CryptoKey>((k) => k instanceof CryptoKey && k.algorithm.name === "Ed25519")` | Key handling is Web Crypto, not a better-effect area |
| `SignaturePrivateKeyFromBytes` | const | `out-of-scope` | `const key = await crypto.subtle.importKey("pkcs8", bytes, "Ed25519", false, ["sign"])` | Import is async and can reject: lift with `airlock({ classify: (cause) => new BadKey({ cause }) })(() => crypto.subtle.importKey(…))` |
| `SignaturePrivateKeyFromFormat` | const | `out-of-scope` | `const key = await crypto.subtle.importKey("pkcs8", material, "Ed25519", false, ["sign"])` | Formats are the Web Crypto ones: `"raw"`, `"jwk"`, `"spki"`, `"pkcs8"` |
| `KeyAgreementPublicKey` | interface | `out-of-scope` | Nothing to declare: write `typeof KeyAgreementPublicKey` after `const KeyAgreementPublicKey = v.custom<CryptoKey>((k) => k instanceof CryptoKey && k.algorithm.name === "X25519")`; the value type is `v.InferOutput<typeof KeyAgreementPublicKey>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `KeyAgreementPublicKey` | const | `out-of-scope` | `v.custom<CryptoKey>((k) => k instanceof CryptoKey && k.algorithm.name === "X25519")` | Key handling is Web Crypto, not a better-effect area |
| `KeyAgreementPublicKeyFromBytes` | const | `out-of-scope` | `const key = await crypto.subtle.importKey("raw", bytes, "X25519", true, [])` | Import is async and can reject: lift with `airlock({ classify: (cause) => new BadKey({ cause }) })(() => crypto.subtle.importKey(…))` |
| `KeyAgreementPublicKeyFromFormat` | const | `out-of-scope` | `const key = await crypto.subtle.importKey("spki", material, "X25519", true, [])` | Formats are the Web Crypto ones: `"raw"`, `"jwk"`, `"spki"`, `"pkcs8"` |
| `KeyAgreementPrivateKey` | interface | `out-of-scope` | Nothing to declare: write `typeof KeyAgreementPrivateKey` after `const KeyAgreementPrivateKey = v.custom<CryptoKey>((k) => k instanceof CryptoKey && k.algorithm.name === "X25519")`; the value type is `v.InferOutput<typeof KeyAgreementPrivateKey>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `KeyAgreementPrivateKey` | const | `out-of-scope` | `v.custom<CryptoKey>((k) => k instanceof CryptoKey && k.algorithm.name === "X25519")` | Key handling is Web Crypto, not a better-effect area |
| `KeyAgreementPrivateKeyFromBytes` | const | `out-of-scope` | `const key = await crypto.subtle.importKey("pkcs8", bytes, "X25519", false, ["deriveBits"])` | Import is async and can reject: lift with `airlock({ classify: (cause) => new BadKey({ cause }) })(() => crypto.subtle.importKey(…))` |
| `KeyAgreementPrivateKeyFromFormat` | const | `out-of-scope` | `const key = await crypto.subtle.importKey("pkcs8", material, "X25519", false, ["deriveBits"])` | Formats are the Web Crypto ones: `"raw"`, `"jwk"`, `"spki"`, `"pkcs8"` |
| `KeyWrapKey` | interface | `out-of-scope` | Nothing to declare: write `typeof KeyWrapKey` after `const KeyWrapKey = v.custom<CryptoKey>((k) => k instanceof CryptoKey && k.algorithm.name === "AES-KW")`; the value type is `v.InferOutput<typeof KeyWrapKey>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `KeyWrapKey` | const | `out-of-scope` | `v.custom<CryptoKey>((k) => k instanceof CryptoKey && k.algorithm.name === "AES-KW")` | Key handling is Web Crypto, not a better-effect area |
| `KeyWrapKeyFromBytes` | const | `out-of-scope` | `const key = await crypto.subtle.importKey("raw", bytes, "AES-KW", false, ["wrapKey", "unwrapKey"])` | Import is async and can reject: lift with `airlock({ classify: (cause) => new BadKey({ cause }) })(() => crypto.subtle.importKey(…))` |
| `KeyWrapKeyFromFormat` | const | `out-of-scope` | `const key = await crypto.subtle.importKey("jwk", material, "AES-KW", false, ["wrapKey", "unwrapKey"])` | Formats are the Web Crypto ones: `"raw"`, `"jwk"`, `"spki"`, `"pkcs8"` |
| `KeyWrapPublicKey` | interface | `out-of-scope` | Nothing to declare: write `typeof KeyWrapPublicKey` after `const KeyWrapPublicKey = v.custom<CryptoKey>((k) => k instanceof CryptoKey && k.algorithm.name === "RSA-OAEP")`; the value type is `v.InferOutput<typeof KeyWrapPublicKey>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `KeyWrapPublicKey` | const | `out-of-scope` | `v.custom<CryptoKey>((k) => k instanceof CryptoKey && k.algorithm.name === "RSA-OAEP")` | Key handling is Web Crypto, not a better-effect area |
| `KeyWrapPublicKeyFromFormat` | const | `out-of-scope` | `const key = await crypto.subtle.importKey("spki", material, { name: "RSA-OAEP", hash: "SHA-256" }, true, ["wrapKey"])` | Formats are the Web Crypto ones: `"raw"`, `"jwk"`, `"spki"`, `"pkcs8"` |
| `KeyWrapPrivateKey` | interface | `out-of-scope` | Nothing to declare: write `typeof KeyWrapPrivateKey` after `const KeyWrapPrivateKey = v.custom<CryptoKey>((k) => k instanceof CryptoKey && k.algorithm.name === "RSA-OAEP")`; the value type is `v.InferOutput<typeof KeyWrapPrivateKey>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `KeyWrapPrivateKey` | const | `out-of-scope` | `v.custom<CryptoKey>((k) => k instanceof CryptoKey && k.algorithm.name === "RSA-OAEP")` | Key handling is Web Crypto, not a better-effect area |
| `KeyWrapPrivateKeyFromFormat` | const | `out-of-scope` | `const key = await crypto.subtle.importKey("pkcs8", material, { name: "RSA-OAEP", hash: "SHA-256" }, false, ["unwrapKey"])` | Formats are the Web Crypto ones: `"raw"`, `"jwk"`, `"spki"`, `"pkcs8"` |
| `Exit` | interface | `not-needed` | Nothing to declare: write `typeof Exit` after `const Exit = v.variant("ok", [v.object({ ok: v.literal(true), value: Value }), v.object({ ok: v.literal(false), error: Failure })])`; the value type is `v.InferOutput<typeof Exit>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `ExitIso` | type | `not-needed` | `Result<A, E>` is already plain data: `{ ok: true, value } \| { ok: false, error }` | No Exit |
| `Exit` | function | `not-needed` | `v.variant("ok", [v.object({ ok: v.literal(true), value: Value }), v.object({ ok: v.literal(false), error: Failure })])` | The wire shape of `Result<A, E>`; candidate helper `resultSchema(value, error)` in `@better-effect/schema` if recipes need it often |
| `EncodedGraph` | type | `out-of-scope` | `type GraphWire = { nodes: NodeData[]; edges: [number, number][] }` | No graph type (see Graph) |
| `GraphIso` | type | `out-of-scope` | `{ nodes: NodeData[]; edges: [number, number][] }` | No graph type |
| `Graph` | interface | `out-of-scope` | Nothing to declare: write `typeof Graph` after `const Graph = v.object({ nodes: v.array(NodeData), edges: v.array(v.tuple([v.number(), v.number()])) })`; the value type is `v.InferOutput<typeof Graph>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `Graph` | function | `out-of-scope` | `v.object({ nodes: v.array(NodeData), edges: v.array(v.tuple([v.number(), v.number()])) })` | No graph type in better-effect (see Graph) |
| `HashMap` | interface | `not-needed` | Nothing to declare: write `typeof HashMap` after `const HashMap = v.map(v.string(), v.number())`; the value type is `v.InferOutput<typeof HashMap>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `HashMapIso` | type | `not-needed` | `[...map]` | No HashMap |
| `HashMap` | function | `not-needed` | `v.map(v.string(), v.number())` | No HashMap; platform `Map` |
| `HashSet` | interface | `not-needed` | Nothing to declare: write `typeof HashSet` after `const HashSet = v.set(v.string())`; the value type is `v.InferOutput<typeof HashSet>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `HashSetIso` | type | `not-needed` | `[...set]` | No HashSet |
| `HashSet` | function | `not-needed` | `v.set(v.string())` | No HashSet; platform `Set` |
| `Option` | interface | `not-needed` | Nothing to declare: write `typeof Option` after `const Option = v.optional(v.string())`; the value type is `v.InferOutput<typeof Option>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `OptionIso` | type | `not-needed` | `T \| undefined` | No Option |
| `Option` | function | `not-needed` | `v.optional(v.string())` | No Option: absent is `undefined` |
| `OptionFromNullOr` | interface | `not-needed` | Nothing to declare: write `typeof OptionFromNullOr` after `const OptionFromNullOr = v.pipe(v.nullable(v.string()), v.transform((x) => x ?? undefined))`; the value type is `v.InferOutput<typeof OptionFromNullOr>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `OptionFromNullOr` | function | `not-needed` | `v.pipe(v.nullable(v.string()), v.transform((x) => x ?? undefined))` | No Option: `null` on the wire becomes `undefined` |
| `OptionFromUndefinedOr` | interface | `not-needed` | Nothing to declare: write `typeof OptionFromUndefinedOr` after `const OptionFromUndefinedOr = v.optional(v.string())`; the value type is `v.InferOutput<typeof OptionFromUndefinedOr>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `OptionFromUndefinedOr` | function | `not-needed` | `v.optional(v.string())` | No Option: absent is `undefined` |
| `OptionFromNullishOr` | interface | `not-needed` | Nothing to declare: write `typeof OptionFromNullishOr` after `const OptionFromNullishOr = v.pipe(v.nullish(v.string()), v.transform((x) => x ?? undefined))`; the value type is `v.InferOutput<typeof OptionFromNullishOr>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `OptionFromNullishOr` | function | `not-needed` | `v.pipe(v.nullish(v.string()), v.transform((x) => x ?? undefined))` | No Option |
| `Cookie` | interface | `out-of-scope` | Nothing to declare: write `typeof Cookie` after `const Cookie = v.object({ name: v.string(), value: v.string(), options: v.partial(v.object({ path: v.string(), maxAge: v.number(), httpOnly: v.boolean(), secure: v.boolean() })) })`; the value type is `v.InferOutput<typeof Cookie>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `Cookie` | const | `out-of-scope` | `v.object({ name: v.string(), value: v.string(), options: v.partial(v.object({ path: v.string(), maxAge: v.number(), httpOnly: v.boolean(), secure: v.boolean() })) })` | HTTP modelling belongs to the HTTP framework behind the `airlocks/` recipes (DL-05) (DL-05) |
| `Cookies` | interface | `out-of-scope` | Nothing to declare: write `typeof Cookies` after `const Cookies = decode(v.object({ session: v.string() }))(cookie.parse(request.headers.get("cookie") ?? ""))`; the value type is `v.InferOutput<typeof Cookies>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `Cookies` | const | `out-of-scope` | `decode(v.object({ session: v.string() }))(cookie.parse(request.headers.get("cookie") ?? ""))` | Cookie parsing: the framework helper or a cookie library |
| `RecordFromCookies` | interface | `out-of-scope` | Nothing to declare: write `typeof RecordFromCookies` after `const RecordFromCookies = decode(v.object({ session: v.string() }))(cookie.parse(request.headers.get("cookie") ?? ""))`; the value type is `v.InferOutput<typeof RecordFromCookies>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `RecordFromCookies` | const | `out-of-scope` | `decode(v.object({ session: v.string() }))(cookie.parse(request.headers.get("cookie") ?? ""))` | Cookie parsing: the framework helper or a cookie library |
| `Headers` | interface | `out-of-scope` | Nothing to declare: write `typeof Headers` after `const Headers = v.instance(Headers)`; the value type is `v.InferOutput<typeof Headers>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `Headers` | const | `out-of-scope` | `v.instance(Headers)` | The platform `Headers` class; validate specific headers with `decode(schema)(Object.fromEntries(headers))` |
| `RetryAfter` | interface | `out-of-scope` | Nothing to declare: write `typeof RetryAfter` after `const RetryAfter = v.pipe(v.string(), v.transform((s) => (/^\d+$/.test(s) ? Number(s) * 1000 : Math.max(0, Date.parse(s) - Date.now()))))`; the value type is `v.InferOutput<typeof RetryAfter>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `RetryAfter` | const | `out-of-scope` | `v.pipe(v.string(), v.transform((s) => (/^\d+$/.test(s) ? Number(s) * 1000 : Math.max(0, Date.parse(s) - Date.now()))))` | Milliseconds to wait; feeds `retry(op, { delay })` |
| `RetryAfterFromString` | interface | `out-of-scope` | Nothing to declare: write `typeof RetryAfterFromString` after `const RetryAfterFromString = v.pipe(v.string(), v.transform((s) => (/^\d+$/.test(s) ? Number(s) * 1000 : Math.max(0, Date.parse(s) - Date.now()))))`; the value type is `v.InferOutput<typeof RetryAfterFromString>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `RetryAfterFromString` | const | `out-of-scope` | `v.pipe(v.string(), v.transform((s) => (/^\d+$/.test(s) ? Number(s) * 1000 : Math.max(0, Date.parse(s) - Date.now()))))` | Milliseconds to wait; feeds `retry(op, { delay })` |
| `LinkHeaderFromString` | interface | `out-of-scope` | Nothing to declare: write `typeof LinkHeaderFromString` after `const LinkHeaderFromString = v.pipe(v.string(), v.transform((s) => Object.fromEntries([...s.matchAll(/<([^>]+)>;\s*rel="([^"]+)"/g)].map((m) => [m[2], m[1]]))))`; the value type is `v.InferOutput<typeof LinkHeaderFromString>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `LinkHeaderFromString` | const | `out-of-scope` | `v.pipe(v.string(), v.transform((s) => Object.fromEntries([...s.matchAll(/<([^>]+)>;\s*rel="([^"]+)"/g)].map((m) => [m[2], m[1]]))))` | Pagination links: `{ next, prev, last }` |
| `UrlParams` | interface | `out-of-scope` | Nothing to declare: write `typeof UrlParams` after `const UrlParams = v.instance(URLSearchParams)`; the value type is `v.InferOutput<typeof UrlParams>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `UrlParams` | const | `out-of-scope` | `v.instance(URLSearchParams)` | The platform `URLSearchParams` class |
| `JsonFromUrlParamsField` | interface | `out-of-scope` | Nothing to declare: write `typeof JsonFromUrlParamsField` after `const JsonFromUrlParamsField = v.pipe(v.string(), v.transform((s) => JSON.parse(s)), Filter)`; the value type is `v.InferOutput<typeof JsonFromUrlParamsField>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `JsonFromUrlParamsField` | const | `out-of-scope` | `v.pipe(v.string(), v.transform((s) => JSON.parse(s)), Filter)` | A JSON-encoded query parameter |
| `RecordFromUrlParams` | interface | `out-of-scope` | Nothing to declare: write `typeof RecordFromUrlParams` after `const RecordFromUrlParams = decode(Query)(Object.fromEntries(url.searchParams))`; the value type is `v.InferOutput<typeof RecordFromUrlParams>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `RecordFromUrlParams` | const | `out-of-scope` | `decode(Query)(Object.fromEntries(url.searchParams))` | Platform `URLSearchParams` plus one object schema |
| `OptionFromOptionalKey` | interface | `not-needed` | Nothing to declare: write `typeof OptionFromOptionalKey` after `const OptionFromOptionalKey = v.optional(v.string())`; the value type is `v.InferOutput<typeof OptionFromOptionalKey>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `OptionFromOptionalKey` | function | `not-needed` | `v.optional(v.string())` | No Option: absent is `undefined` |
| `OptionFromOptional` | interface | `not-needed` | Nothing to declare: write `typeof OptionFromOptional` after `const OptionFromOptional = v.optional(v.string())`; the value type is `v.InferOutput<typeof OptionFromOptional>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `OptionFromOptional` | function | `not-needed` | `v.optional(v.string())` | No Option: absent is `undefined` |
| `OptionFromOptionalNullOr` | interface | `not-needed` | Nothing to declare: write `typeof OptionFromOptionalNullOr` after `const OptionFromOptionalNullOr = v.pipe(v.nullish(v.string()), v.transform((x) => x ?? undefined))`; the value type is `v.InferOutput<typeof OptionFromOptionalNullOr>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `OptionFromOptionalNullOr` | function | `not-needed` | `v.pipe(v.nullish(v.string()), v.transform((x) => x ?? undefined))` | No Option |
| `Redacted` | interface | `not-needed` | Nothing to declare: write `typeof Redacted` after `const Redacted = v.pipe(v.string(), v.transform((s) => redacted(s)))`; the value type is `v.InferOutput<typeof Redacted>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `Redacted` | function | `package` | `v.pipe(v.string(), v.transform((s) => redacted(s)))` | `redacted` is the existing `@better-effect/config` proposal; issues must never echo the input for such fields R-B: consumer of the accepted `@better-effect/config` `redacted`/`reveal` proposal → `package` (same rule as `http/Headers#redact`, `http/UrlParams#redact`); the defining rows in `effect/Redacted` stay `new-in-be` until G2 lists them. |
| `RedactedFromValue` | interface | `not-needed` | Nothing to declare: write `typeof RedactedFromValue` after `const RedactedFromValue = v.pipe(v.string(), v.transform((s) => redacted(s)))`; the value type is `v.InferOutput<typeof RedactedFromValue>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `RedactedFromValue` | function | `package` | `v.pipe(v.string(), v.transform((s) => redacted(s)))` | `redacted` is the existing `@better-effect/config` proposal; issues must never echo the input for such fields R-B: consumer of the accepted `@better-effect/config` `redacted`/`reveal` proposal → `package` (same rule as `http/Headers#redact`, `http/UrlParams#redact`); the defining rows in `effect/Redacted` stay `new-in-be` until G2 lists them. |
| `Result` | interface | `not-needed` | Nothing to declare: write `typeof Result` after `const Result = v.variant("ok", [v.object({ ok: v.literal(true), value: Value }), v.object({ ok: v.literal(false), error: Failure })])`; the value type is `v.InferOutput<typeof Result>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `ResultIso` | type | `not-needed` | `Result<A, E>` is already plain data | Nothing to convert |
| `Result` | function | `not-needed` | `v.variant("ok", [v.object({ ok: v.literal(true), value: Value }), v.object({ ok: v.literal(false), error: Failure })])` | The wire shape of `Result<A, E>`; candidate helper `resultSchema(value, error)` in `@better-effect/schema` if recipes need it often |
| `SemVer` | interface | `out-of-scope` | Nothing to declare: write `typeof SemVer` after `const SemVer = v.pipe(v.string(), v.check((s) => semver.valid(s) !== null, "not a semantic version"))`; the value type is `v.InferOutput<typeof SemVer>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `SemVer` | const | `out-of-scope` | `v.pipe(v.string(), v.check((s) => semver.valid(s) !== null, "not a semantic version"))` | See SemVer: a semver library |
| `SemVerFromString` | interface | `out-of-scope` | Nothing to declare: write `typeof SemVerFromString` after `const SemVerFromString = v.pipe(v.string(), v.check((s) => semver.valid(s) !== null, "not a semantic version"))`; the value type is `v.InferOutput<typeof SemVerFromString>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `SemVerFromString` | const | `out-of-scope` | `v.pipe(v.string(), v.check((s) => semver.valid(s) !== null, "not a semantic version"))` | See SemVer: a semver library |
| `SemVerRange` | interface | `out-of-scope` | Nothing to declare: write `typeof SemVerRange` after `const SemVerRange = v.pipe(v.string(), v.check((s) => semver.validRange(s) !== null, "not a version range"))`; the value type is `v.InferOutput<typeof SemVerRange>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `SemVerRange` | const | `out-of-scope` | `v.pipe(v.string(), v.check((s) => semver.validRange(s) !== null, "not a version range"))` | See SemVerRange |
| `SemVerRangeFromString` | interface | `out-of-scope` | Nothing to declare: write `typeof SemVerRangeFromString` after `const SemVerRangeFromString = v.pipe(v.string(), v.check((s) => semver.validRange(s) !== null, "not a version range"))`; the value type is `v.InferOutput<typeof SemVerRangeFromString>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `SemVerRangeFromString` | const | `out-of-scope` | `v.pipe(v.string(), v.check((s) => semver.validRange(s) !== null, "not a version range"))` | See SemVerRange |
| `Class` | interface | `not-needed` | Nothing to declare: the type is inferred from what you write, `const User = v.object({ id: v.string(), name: v.string() }); type User = v.InferOutput<typeof User>;` | Per-combinator interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `makeClassTrusted` | function | `not-needed` | `const user: User = { id, name }` (a typed object literal skips validation by definition) | No class construction step to bypass |
| `Class` | const | `standard` | `const User = v.object({ id: v.string(), name: v.string() }); type User = v.InferOutput<typeof User>;` | Data is a plain object type (C-07: no class-expression patterns); add functions next to it, not methods on it |
| `TaggedClass` | const | `standard` | `const Circle = v.object({ kind: v.literal("Circle"), radius: v.number() }); type Circle = v.InferOutput<typeof Circle>;` |  |
| `Error` | const | `open` | Q-C11-09: does `Tagged` get a schema-backed variant? Today, class plus wire schema side by side: `class NotFound extends Tagged("NotFound")<{ id: string }> {}  const NotFoundWire = v.object({ name: v.literal("NotFound"), id: v.string() })` | Schema-backed errors that cross a process boundary |
| `TaggedError` | const | `open` | Q-C11-09: does `Tagged` get a schema-backed variant? Today, class plus wire schema side by side: `class NotFound extends Tagged("NotFound")<{ id: string }> {}  const NotFoundWire = v.object({ name: v.literal("NotFound"), id: v.string() })` | Schema-backed errors that cross a process boundary |
| `overrideToFormatter` | function | `platform` | `JSON.stringify(value, null, 2)` | No derived formatter; `util.inspect(value, { depth: 4 })` for diagnostics |
| `toFormatter` | function | `platform` | `JSON.stringify(value, null, 2)`; for values that may hold bigint or cycles (`JSON.stringify` throws on both): `util.inspect(value, { depth: 4 })` or a safe replacer | No derived formatter; `util.inspect(value, { depth: 4 })` for diagnostics |
| `overrideToEquivalence` | function | `platform` | `util.isDeepStrictEqual(a, b)` | No derived equivalence; outside Node use a deep-equal function from a utility library |
| `toEquivalence` | function | `platform` | `util.isDeepStrictEqual(a, b)` | No derived equivalence; outside Node use a deep-equal function from a utility library |
| `toRepresentation` | function | `not-needed` | `toJsonSchema(User)` | No private serialisable representation; JSON Schema is the portable one (see SchemaRepresentation) |
| `ToJsonSchemaOptions` | interface | `standard` | `{ target: "draft-2020-12" }` passed to the JSON Schema emitter |  |
| `toJsonSchemaDocument` | function | `standard` | `toJsonSchema(User, { target: "draft-2020-12" })` | The validator's emitter, or the Standard JSON Schema interface (Q-C11-08) |
| `toCodecJson` | interface | `not-needed` | Nothing to declare: the type is inferred from what you write, `const user = await use(decode(User)(JSON.parse(text)))` | Per-combinator interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `toCodecJson` | const | `standard` | `const user = await use(decode(User)(JSON.parse(text)))` | JSON is the default wire format: `JSON.parse` in, `JSON.stringify(toWire(x))` out (Q-C08-11 for the out side) |
| `toCodecIso` | const | `not-needed` | `{ ...user, address: { ...user.address, city } }` (or `structuredClone` plus assignment) | No optics and no Iso derivation (see Optic); update by spread |
| `StringTree` | type | `not-needed` | Nothing to declare: the type is inferred from what you write, `type StringTree = string \| undefined \| StringTree[] \| { [k: string]: StringTree }` | Per-combinator interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `toCodecStringTree` | interface | `not-needed` | Nothing to declare: the type is inferred from what you write, `await use(decode(Form)(Object.fromEntries(formData)))` | Per-combinator interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `toCodecStringTree` | const | `standard` | `await use(decode(Form)(Object.fromEntries(formData)))` | String-only inputs (forms, query strings, env): convert in the schema (`v.pipe(v.string(), v.toNumber())`, `v.toDate()`, …) |
| `toCodecArrayFromSingle` | interface | `not-needed` | Nothing to declare: the type is inferred from what you write, `v.pipe(v.unknown(), v.transform((x) => (Array.isArray(x) ? x : [x])), v.array(Item))` | Per-combinator interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `toCodecArrayFromSingle` | const | `standard` | `v.pipe(v.unknown(), v.transform((x) => (Array.isArray(x) ? x : [x])), v.array(Item))` |  |
| `toCodecGoJson` | interface | `not-needed` | Nothing to declare: the type is inferred from what you write, `v.pipe(v.nullable(v.array(Item)), v.transform((xs) => xs ?? []))` | Per-combinator interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `toCodecGoJson` | const | `standard` | `v.pipe(v.nullable(v.array(Item)), v.transform((xs) => xs ?? []))` | Go encodes empty slices as `null`; normalise at the edge |
| `toEncoderXml` | function | `out-of-scope` | `new XMLBuilder({ format: true }).build(toWire(user))` | XML serialisation: an XML library |
| `toIso` | function | `not-needed` | `{ ...user, address: { ...user.address, city } }` (or `structuredClone` plus assignment) | No optics and no Iso derivation (see Optic); update by spread |
| `toIsoSource` | function | `not-needed` | `{ ...user, address: { ...user.address, city } }` (or `structuredClone` plus assignment) | No optics and no Iso derivation (see Optic); update by spread |
| `toIsoFocus` | function | `not-needed` | `{ ...user, address: { ...user.address, city } }` (or `structuredClone` plus assignment) | No optics and no Iso derivation (see Optic); update by spread |
| `overrideToCodecIso` | interface | `not-needed` | Nothing to declare: the type is inferred from what you write, `{ ...user, address: { ...user.address, city } }` | Per-combinator interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `overrideToCodecIso` | function | `not-needed` | `{ ...user, address: { ...user.address, city } }` (or `structuredClone` plus assignment) | No optics and no Iso derivation (see Optic); update by spread |
| `toDifferJsonPatch` | function | `out-of-scope` | `const patch = jsonpatch.compare(before, after)` | JSON Patch: a JSON Patch library (see JsonPatch) |
| `Tree` | type | `not-needed` | Nothing to declare: the type is inferred from what you write, `const tree = <T>(leaf: v.GenericSchema<unknown, T>): v.GenericSchema<unknown, Tree<T>> => v.lazy(() => v.union([leaf, v.array(tree(leaf)), v.record(v.string(), tree(leaf))]))` | Per-combinator interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `TreeRecord` | interface | `not-needed` | Nothing to declare: write `typeof TreeRecord` after `const TreeRecord = v.record(v.string(), tree(leaf))`; the value type is `v.InferOutput<typeof TreeRecord>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `Tree` | function | `standard` | `const tree = <T>(leaf: v.GenericSchema<unknown, T>): v.GenericSchema<unknown, Tree<T>> => v.lazy(() => v.union([leaf, v.array(tree(leaf)), v.record(v.string(), tree(leaf))]))` |  |
| `Json` | type | `not-needed` | Nothing to declare: write `typeof Json` after `const Json = v.pipe(v.string(), v.parseJson())`; the value type is `v.InferOutput<typeof Json>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `JsonArray` | interface | `not-needed` | Nothing to declare: write `typeof JsonArray` after `const JsonArray = v.array(v.pipe(v.string(), v.parseJson()))`; the value type is `v.InferOutput<typeof JsonArray>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `JsonObject` | interface | `not-needed` | Nothing to declare: write `typeof JsonObject` after `const JsonObject = v.record(v.string(), v.pipe(v.string(), v.parseJson()))`; the value type is `v.InferOutput<typeof JsonObject>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `Json` | const | `standard` | `v.pipe(v.string(), v.parseJson())` | Type: `type Json = string \| number \| boolean \| null \| Json[] \| { [k: string]: Json }` |
| `JsonObject` | const | `standard` | `v.record(v.string(), v.pipe(v.string(), v.parseJson()))` |  |
| `MutableJson` | type | `not-needed` | Nothing to declare: write `typeof MutableJson` after `const MutableJson = v.pipe(v.string(), v.parseJson())`; the value type is `v.InferOutput<typeof MutableJson>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `MutableJsonArray` | interface | `not-needed` | Nothing to declare: write `typeof MutableJsonArray` after `const MutableJsonArray = v.array(v.pipe(v.string(), v.parseJson()))`; the value type is `v.InferOutput<typeof MutableJsonArray>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `MutableJsonObject` | interface | `not-needed` | Nothing to declare: write `typeof MutableJsonObject` after `const MutableJsonObject = v.record(v.string(), v.pipe(v.string(), v.parseJson()))`; the value type is `v.InferOutput<typeof MutableJsonObject>` | Per-schema interface types disappear; every schema is a `StandardSchemaV1<In, Out>` |
| `MutableJson` | const | `standard` | `v.pipe(v.string(), v.parseJson())` | Type: `type Json = string \| number \| boolean \| null \| Json[] \| { [k: string]: Json }` |
| `resolveAnnotations` | function | `standard` | `v.getMetadata(schema)` | Metadata lookup is validator-specific; JSON Schema output is the portable view |
| `resolveAnnotationsKey` | function | `standard` | `v.getMetadata(schema)` | Metadata lookup is validator-specific; JSON Schema output is the portable view |
| `Annotations` | namespace | `standard` | `v.metadata({ title, description, examples })` on the schema; the metadata type is the validator's | Annotation vocabulary is the validator's and JSON Schema's |

## You already have this

Seven hundred and nine exports, including a schema for IPv6 unique-local addresses and one for DNS NAPTR records. The validator you already use covers the first six hundred; the rest are a regex and an object literal.

**The concept is gone; write this instead** (`not-needed`, 207)

- `Schema.Optionality` → `nick?: string` in the inferred type; `v.optional(S)` in the schema
- `Schema.Mutability` → `readonly` in your own type alias if you want it
- `Schema.ConstructorDefault` → `v.optional(S, value)` on the field
- `Schema.declareConstructor` (interface) → Nothing to declare: the type is inferred from what you write, `const boxOf = <T>(item: StandardSchemaV1<unknown, T>) => v.custom<Box<T>>((x) => x instanceof Box)`
- `Schema.declare` (interface) → Nothing to declare: the type is inferred from what you write, `v.custom<Money>((x) => x instanceof Money)`
- `Schema.revealBottom` → `type User = v.InferOutput<typeof UserSchema>`
- `Schema.ConstraintRebuildable` → Nothing to write; schemas are not rebuilt from an AST
- `Schema.revealCodec` → `type User = v.InferOutput<typeof UserSchema>`
- `Schema.Optic` → `{ ...user, name }` (spread update); no optics (see Optic)
- `Schema.toStandardSchemaV1` → `User` (nothing to convert)
- `Schema.make` → `v.string()` (use the validator constructors)
- `Schema.optionalKey` (interface) → Nothing to declare: the type is inferred from what you write, `v.object({ nick: v.optional(v.string()) })`
- `Schema.optional` (interface) → Nothing to declare: the type is inferred from what you write, `v.object({ nick: v.optional(v.string()) })`
- `Schema.mutableKey` (interface) → Nothing to declare: the type is inferred from what you write, `type Draft = { -readonly [K in keyof User]: User[K] }`
- `Schema.mutableKey` (const) → `type Draft = { -readonly [K in keyof User]: User[K] }` (or just declare the field without `readonly`)
- `Schema.readonlyKey` → `type Draft = { -readonly [K in keyof User]: User[K] }` (or just declare the field without `readonly`)
- `Schema.toType` (interface) → Nothing to declare: the type is inferred from what you write, `type User = v.InferOutput<typeof UserSchema>`
- `Schema.toEncoded` (interface) → Nothing to declare: the type is inferred from what you write, `type UserWire = v.InferInput<typeof UserSchema>`
- `Schema.Literal` (interface) → Nothing to declare: write `typeof Literal` after `const Literal = v.literal("active")`; the value type is `v.InferOutput<typeof Literal>`
- `Schema.TemplateLiteral` (namespace) → `v.InferOutput<typeof schema>` for the value type of a `TemplateLiteral` schema; field and element types come from indexing it (`User["address"]`)
- `Schema.TemplateLiteral` (interface) → Nothing to declare: write `typeof TemplateLiteral` after `const TemplateLiteral = v.pipe(v.string(), v.regex(/^user_-?\d+(?:\.\d+)?$/))`; the value type is `v.InferOutput<typeof TemplateLiteral>`
- `Schema.TemplateLiteralParser` (namespace) → `v.InferOutput<typeof schema>` for the value type of a `TemplateLiteralParser` schema; field and element types come from indexing it (`User["address"]`)
- `Schema.TemplateLiteralParser` (interface) → Nothing to declare: write `typeof TemplateLiteralParser` after `const TemplateLiteralParser = v.pipe(v.string(), v.regex(/^user_(\d+)$/), v.transform((s) => ["user_", Number(s.slice(5))] as const))`; the value type is `v.InferOutput<typeof TemplateLiteralParser>`
- `Schema.Enum` (interface) → Nothing to declare: write `typeof Enum` after `const Enum = v.enum(Direction)`; the value type is `v.InferOutput<typeof Enum>`
- `Schema.Never` (interface) → Nothing to declare: write `typeof Never` after `const Never = v.never()`; the value type is `v.InferOutput<typeof Never>`
- `Schema.Any` (interface) → Nothing to declare: write `typeof Any` after `const Any = v.any()`; the value type is `v.InferOutput<typeof Any>`
- `Schema.Unknown` (interface) → Nothing to declare: write `typeof Unknown` after `const Unknown = v.unknown()`; the value type is `v.InferOutput<typeof Unknown>`
- `Schema.Null` (interface) → Nothing to declare: write `typeof Null` after `const Null = v.null()`; the value type is `v.InferOutput<typeof Null>`
- `Schema.Undefined` (interface) → Nothing to declare: write `typeof Undefined` after `const Undefined = v.undefined()`; the value type is `v.InferOutput<typeof Undefined>`
- `Schema.String` (interface) → Nothing to declare: write `typeof String` after `const String = v.string()`; the value type is `v.InferOutput<typeof String>`
- `Schema.StringForLiteralAutocomplete` (interface) → Nothing to declare: write `typeof StringForLiteralAutocomplete` after `const StringForLiteralAutocomplete = v.string() as unknown as StandardSchemaV1<unknown, "asc" | "desc" | (string & {})>`; the value type is `v.InferOutput<typeof StringForLiteralAutocomplete>`
- `Schema.Number` (interface) → Nothing to declare: write `typeof Number` after `const Number = v.number()`; the value type is `v.InferOutput<typeof Number>`
- `Schema.Boolean` (interface) → Nothing to declare: write `typeof Boolean` after `const Boolean = v.boolean()`; the value type is `v.InferOutput<typeof Boolean>`
- `Schema.Symbol` (interface) → Nothing to declare: write `typeof Symbol` after `const Symbol = v.symbol()`; the value type is `v.InferOutput<typeof Symbol>`
- `Schema.BigInt` (interface) → Nothing to declare: write `typeof BigInt` after `const BigInt = v.bigint()`; the value type is `v.InferOutput<typeof BigInt>`
- `Schema.Void` (interface) → Nothing to declare: write `typeof Void` after `const Void = v.void()`; the value type is `v.InferOutput<typeof Void>`
- `Schema.ObjectKeyword` (interface) → Nothing to declare: write `typeof ObjectKeyword` after `const ObjectKeyword = v.custom<object>((x) => (typeof x === "object" && x !== null) || typeof x === "function")`; the value type is `v.InferOutput<typeof ObjectKeyword>`
- `Schema.UniqueSymbol` (interface) → Nothing to declare: write `typeof UniqueSymbol` after `const UniqueSymbol = v.custom<typeof marker>((x) => x === marker)`; the value type is `v.InferOutput<typeof UniqueSymbol>`
- `Schema.Struct` (namespace) → `v.InferOutput<typeof schema>` for the value type of a `Struct` schema; field and element types come from indexing it (`User["address"]`)
- `Schema.Struct` (interface) → Nothing to declare: write `typeof Struct` after `const Struct = v.object({ id: v.string(), age: v.number() })`; the value type is `v.InferOutput<typeof Struct>`
- `Schema.encodeKeys` (interface) → Nothing to declare: the type is inferred from what you write, `v.pipe(v.object({ user_id: v.string() }), v.transform(({ user_id }) => ({ userId: user_id })))`
- `Schema.Record` (namespace) → `v.InferOutput<typeof schema>` for the value type of a `Record` schema; field and element types come from indexing it (`User["address"]`)
- `Schema.$Record` → Nothing to declare: write `typeof Record` after `const Record = v.record(v.string(), v.number())`; the value type is `v.InferOutput<typeof Record>`
- `Schema.StructWithRest` (namespace) → `v.InferOutput<typeof schema>` for the value type of a `StructWithRest` schema; field and element types come from indexing it (`User["address"]`)
- `Schema.StructWithRest` (interface) → Nothing to declare: write `typeof StructWithRest` after `const StructWithRest = v.objectWithRest({ id: v.string() }, v.number())`; the value type is `v.InferOutput<typeof StructWithRest>`
- `Schema.Tuple` (namespace) → `v.InferOutput<typeof schema>` for the value type of a `Tuple` schema; field and element types come from indexing it (`User["address"]`)
- `Schema.Tuple` (interface) → Nothing to declare: write `typeof Tuple` after `const Tuple = v.tuple([v.string(), v.number()])`; the value type is `v.InferOutput<typeof Tuple>`
- `Schema.TupleWithRest` (namespace) → `v.InferOutput<typeof schema>` for the value type of a `TupleWithRest` schema; field and element types come from indexing it (`User["address"]`)
- `Schema.TupleWithRest` (interface) → Nothing to declare: write `typeof TupleWithRest` after `const TupleWithRest = v.tupleWithRest([v.string()], v.number())`; the value type is `v.InferOutput<typeof TupleWithRest>`
- `Schema.$Array` → Nothing to declare: write `typeof Array` after `const Array = v.array(v.string())`; the value type is `v.InferOutput<typeof Array>`
- `Schema.NonEmptyArray` (interface) → Nothing to declare: write `typeof NonEmptyArray` after `const NonEmptyArray = v.pipe(v.array(v.string()), v.minLength(1))`; the value type is `v.InferOutput<typeof NonEmptyArray>`
- `Schema.ArrayEnsure` (interface) → Nothing to declare: write `typeof ArrayEnsure` after `const ArrayEnsure = v.pipe(v.unknown(), v.transform((x) => (Array.isArray(x) ? x : [x])), v.array(v.string()))`; the value type is `v.InferOutput<typeof ArrayEnsure>`
- `Schema.UniqueArray` (interface) → Nothing to declare: write `typeof UniqueArray` after `const UniqueArray = v.pipe(v.array(v.string()), v.check((xs) => new Set(xs).size === xs.length, "duplicates"))`; the value type is `v.InferOutput<typeof UniqueArray>`
- `Schema.mutable` (interface) → Nothing to declare: the type is inferred from what you write, `type Draft = { -readonly [K in keyof User]: User[K] }`
- `Schema.mutable` (const) → `type Draft = { -readonly [K in keyof User]: User[K] }` (or just declare the field without `readonly`)
- `Schema.Union` (interface) → Nothing to declare: write `typeof Union` after `const Union = v.union([v.string(), v.number()])`; the value type is `v.InferOutput<typeof Union>`
- `Schema.Literals` (interface) → Nothing to declare: write `typeof Literals` after `const Literals = v.picklist(["draft", "active", "closed"])`; the value type is `v.InferOutput<typeof Literals>`
- `Schema.NullOr` (interface) → Nothing to declare: write `typeof NullOr` after `const NullOr = v.nullable(v.string())`; the value type is `v.InferOutput<typeof NullOr>`
- `Schema.UndefinedOr` (interface) → Nothing to declare: write `typeof UndefinedOr` after `const UndefinedOr = v.optional(v.string())`; the value type is `v.InferOutput<typeof UndefinedOr>`
- `Schema.NullishOr` (interface) → Nothing to declare: write `typeof NullishOr` after `const NullishOr = v.nullish(v.string())`; the value type is `v.InferOutput<typeof NullishOr>`
- `Schema.suspend` (interface) → Nothing to declare: the type is inferred from what you write, `const Node: v.GenericSchema<unknown, Node> = v.lazy(() => v.object({ value: v.number(), children: v.array(Node) }))`
- `Schema.refine` (interface) → Nothing to declare: the type is inferred from what you write, `v.pipe(v.string(), v.check((s): s is `${number}px` => /^\d+px$/.test(s)))`
- `Schema.brand` (interface) → Nothing to declare: the type is inferred from what you write, `v.pipe(v.string(), v.uuid(), v.brand("UserId"))`
- `Schema.middlewareDecoding` (interface) → Nothing to declare: the type is inferred from what you write, `recover(decode(User)(input), { ParseError: () => guestUser })`
- `Schema.decodeTo` (interface) → Nothing to declare: the type is inferred from what you write, `v.pipe(v.string(), v.pipe(v.unknown(), v.transform(Number), v.number()), v.pipe(v.number(), v.integer()))`
- `Schema.compose` → Nothing to declare: the type is inferred from what you write, `v.pipe(v.string(), v.pipe(v.unknown(), v.transform(Number), v.number()), v.pipe(v.number(), v.integer()))`
- `Schema.WithoutConstructorDefault` → Nothing to write; a schema without `v.optional(S, default)` simply has none
- `Schema.withConstructorDefault` (interface) → Nothing to declare: the type is inferred from what you write, `v.object({ role: v.optional(v.string(), "member") })`
- `Schema.withDecodingDefaultKey` (interface) → Nothing to declare: the type is inferred from what you write, `v.object({ role: v.optional(v.string(), "member") })`
- `Schema.withDecodingDefaultTypeKey` (interface) → Nothing to declare: the type is inferred from what you write, `v.object({ role: v.optional(v.string(), "member") })`
- `Schema.withDecodingDefault` (interface) → Nothing to declare: the type is inferred from what you write, `v.object({ role: v.optional(v.string(), "member") })`
- `Schema.withDecodingDefaultType` (interface) → Nothing to declare: the type is inferred from what you write, `v.object({ role: v.optional(v.string(), "member") })`
- `Schema.tag` (interface) → Nothing to declare: the type is inferred from what you write, `v.literal("Circle")`
- `Schema.TaggedStruct` (type) → Nothing to declare: write `typeof TaggedStruct` after `const TaggedStruct = v.object({ kind: v.literal("Circle"), radius: v.number() })`; the value type is `v.InferOutput<typeof TaggedStruct>`
- `Schema.toTaggedUnion` (type) → Nothing to declare: the type is inferred from what you write, `v.variant("kind", [Circle, Square])`
- `Schema.TaggedUnion` (interface) → Nothing to declare: write `typeof TaggedUnion` after `const TaggedUnion = v.variant("kind", [Circle, Square])`; the value type is `v.InferOutput<typeof TaggedUnion>`
- `Schema.Opaque` (interface) → Nothing to declare: the type is inferred from what you write, `const UserSchema = v.object({ id: v.string() }); interface User extends v.InferOutput<typeof UserSchema> {}`
- `Schema.instanceOf` (interface) → Nothing to declare: the type is inferred from what you write, `v.instance(Date)`
- `Schema.Finite` (interface) → Nothing to declare: write `typeof Finite` after `const Finite = v.pipe(v.number(), v.finite())`; the value type is `v.InferOutput<typeof Finite>`
- `Schema.makeIsGreaterThan` → `schema.refine((x) => compare(x, min) > 0)`
- `Schema.makeIsGreaterThanOrEqualTo` → `schema.refine((x) => compare(x, min) >= 0)`
- `Schema.makeIsLessThan` → `schema.refine((x) => compare(x, max) < 0)`
- `Schema.makeIsLessThanOrEqualTo` → `schema.refine((x) => compare(x, max) <= 0)`
- `Schema.makeIsBetween` → `schema.refine((x) => compare(x, min) >= 0 && compare(x, max) <= 0)`
- `Schema.makeIsMultipleOf` → `schema.refine((x) => remainder(x, step) === zero)`
- `Schema.Int` (interface) → Nothing to declare: write `typeof Int` after `const Int = v.pipe(v.number(), v.integer())`; the value type is `v.InferOutput<typeof Int>`
- `Schema.Natural` (interface) → Nothing to declare: write `typeof Natural` after `const Natural = v.pipe(v.number(), v.integer(), v.minValue(0))`; the value type is `v.InferOutput<typeof Natural>`
- `Schema.NonEmptyString` (interface) → Nothing to declare: write `typeof NonEmptyString` after `const NonEmptyString = v.pipe(v.string(), v.minLength(1))`; the value type is `v.InferOutput<typeof NonEmptyString>`
- `Schema.Char` (interface) → Nothing to declare: write `typeof Char` after `const Char = v.pipe(v.string(), v.length(1))`; the value type is `v.InferOutput<typeof Char>`
- `Schema.ErrorInstance` (interface) → Nothing to declare: write `typeof ErrorInstance` after `const ErrorInstance = v.instance(Error)`; the value type is `v.InferOutput<typeof ErrorInstance>`
- `Schema.Defect` (interface) → Nothing to declare: write `typeof Defect` after `const Defect = v.pipe(v.unknown(), v.transform((e) => (e instanceof Error ? { name: e.name, message: e.message } : { message: String(e) })))`; the value type is `v.InferOutput<typeof Defect>`
- `Schema.$ReadonlyMap` → Nothing to declare: write `typeof ReadonlyMap` after `const ReadonlyMap = v.map(v.string(), v.number())`; the value type is `v.InferOutput<typeof ReadonlyMap>`
- `Schema.ReadonlyMapIso` → `[...map]` (entries array) is the plain view of a `Map`
- `Schema.$ReadonlySet` → Nothing to declare: write `typeof ReadonlySet` after `const ReadonlySet = v.set(v.string())`; the value type is `v.InferOutput<typeof ReadonlySet>`
- `Schema.ReadonlySetIso` → `[...set]` is the plain view of a `Set`
- `Schema.RegExp` (interface) → Nothing to declare: write `typeof RegExp` after `const RegExp = v.instance(RegExp)`; the value type is `v.InferOutput<typeof RegExp>`
- `Schema.URL` (interface) → Nothing to declare: write `typeof URL` after `const URL = v.instance(URL)`; the value type is `v.InferOutput<typeof URL>`
- `Schema.URLFromString` (interface) → Nothing to declare: write `typeof URLFromString` after `const URLFromString = v.pipe(v.string(), v.url(), v.transform((s) => new URL(s)))`; the value type is `v.InferOutput<typeof URLFromString>`
- `Schema.Date` (interface) → Nothing to declare: write `typeof Date` after `const Date = v.date()`; the value type is `v.InferOutput<typeof Date>`
- `Schema.DateFromString` (interface) → Nothing to declare: write `typeof DateFromString` after `const DateFromString = v.pipe(v.string(), v.isoTimestamp(), v.transform((s) => new Date(s)))`; the value type is `v.InferOutput<typeof DateFromString>`
- `Schema.DateFromMillis` (interface) → Nothing to declare: write `typeof DateFromMillis` after `const DateFromMillis = v.pipe(v.number(), v.transform((ms) => new Date(ms)))`; the value type is `v.InferOutput<typeof DateFromMillis>`
- `Schema.fromJsonString` (interface) → Nothing to declare: the type is inferred from what you write, `v.pipe(v.string(), v.transform((s) => JSON.parse(s)), Payload)`
- `Schema.File` (interface) → Nothing to declare: write `typeof File` after `const File = v.file()`; the value type is `v.InferOutput<typeof File>`
- `Schema.FormData` (interface) → Nothing to declare: write `typeof FormData` after `const FormData = v.instance(FormData)`; the value type is `v.InferOutput<typeof FormData>`
- `Schema.fromFormData` (interface) → Nothing to declare: the type is inferred from what you write, `decode(SignupForm)(Object.fromEntries(formData))`
- `Schema.URLSearchParams` (interface) → Nothing to declare: write `typeof URLSearchParams` after `const URLSearchParams = v.instance(URLSearchParams)`; the value type is `v.InferOutput<typeof URLSearchParams>`
- `Schema.fromURLSearchParams` (interface) → Nothing to declare: the type is inferred from what you write, `decode(Query)(Object.fromEntries(url.searchParams))`
- `Schema.NumberFromString` (interface) → Nothing to declare: write `typeof NumberFromString` after `const NumberFromString = v.pipe(v.unknown(), v.transform(Number), v.number())`; the value type is `v.InferOutput<typeof NumberFromString>`
- `Schema.FiniteFromString` (interface) → Nothing to declare: write `typeof FiniteFromString` after `const FiniteFromString = v.pipe(v.unknown(), v.transform(Number), v.number(), v.finite())`; the value type is `v.InferOutput<typeof FiniteFromString>`
- `Schema.BigIntFromString` (interface) → Nothing to declare: write `typeof BigIntFromString` after `const BigIntFromString = v.pipe(v.unknown(), v.transform((x) => BigInt(x as string)), v.bigint())`; the value type is `v.InferOutput<typeof BigIntFromString>`
- `Schema.Trimmed` (interface) → Nothing to declare: write `typeof Trimmed` after `const Trimmed = v.pipe(v.string(), v.check((s) => s === s.trim(), "untrimmed"))`; the value type is `v.InferOutput<typeof Trimmed>`
- `Schema.Trim` (interface) → Nothing to declare: write `typeof Trim` after `const Trim = v.pipe(v.string(), v.trim())`; the value type is `v.InferOutput<typeof Trim>`
- `Schema.StringFromBase64` (interface) → Nothing to declare: write `typeof StringFromBase64` after `const StringFromBase64 = v.pipe(v.string(), v.base64(), v.transform((s) => new TextDecoder().decode(Uint8Array.fromBase64(s))))`; the value type is `v.InferOutput<typeof StringFromBase64>`
- `Schema.StringFromBase64Url` (interface) → Nothing to declare: write `typeof StringFromBase64Url` after `const StringFromBase64Url = v.pipe(v.string(), v.regex(/^[A-Za-z0-9_-]*={0,2}$/), v.transform((s) => new TextDecoder().decode(Uint8Array.fromBase64(s, { alphabet: "base64url" }))))`; the value type is `v.InferOutput<typeof StringFromBase64Url>`
- `Schema.StringFromHex` (interface) → Nothing to declare: write `typeof StringFromHex` after `const StringFromHex = v.pipe(v.string(), v.hexadecimal(), v.transform((s) => new TextDecoder().decode(Uint8Array.fromHex(s))))`; the value type is `v.InferOutput<typeof StringFromHex>`
- `Schema.StringFromUriComponent` (interface) → Nothing to declare: write `typeof StringFromUriComponent` after `const StringFromUriComponent = v.pipe(v.string(), v.transform((s) => decodeURIComponent(s)))`; the value type is `v.InferOutput<typeof StringFromUriComponent>`
- `Schema.BooleanFromBit` (interface) → Nothing to declare: write `typeof BooleanFromBit` after `const BooleanFromBit = v.pipe(v.union([v.literal(0), v.literal(1)]), v.transform((bit) => bit === 1))`; the value type is `v.InferOutput<typeof BooleanFromBit>`
- `Schema.Uint8Array` (interface) → Nothing to declare: write `typeof Uint8Array` after `const Uint8Array = v.instance(Uint8Array)`; the value type is `v.InferOutput<typeof Uint8Array>`
- `Schema.Uint8ArrayFromBase64` (interface) → Nothing to declare: write `typeof Uint8ArrayFromBase64` after `const Uint8ArrayFromBase64 = v.pipe(v.string(), v.base64(), v.transform((s) => Uint8Array.fromBase64(s)))`; the value type is `v.InferOutput<typeof Uint8ArrayFromBase64>`
- `Schema.Uint8ArrayFromBase64Url` (interface) → Nothing to declare: write `typeof Uint8ArrayFromBase64Url` after `const Uint8ArrayFromBase64Url = v.pipe(v.string(), v.regex(/^[A-Za-z0-9_-]*={0,2}$/), v.transform((s) => Uint8Array.fromBase64(s, { alphabet: "base64url" })))`; the value type is `v.InferOutput<typeof Uint8ArrayFromBase64Url>`
- `Schema.Uint8ArrayFromHex` (interface) → Nothing to declare: write `typeof Uint8ArrayFromHex` after `const Uint8ArrayFromHex = v.pipe(v.string(), v.hexadecimal(), v.transform((s) => Uint8Array.fromHex(s)))`; the value type is `v.InferOutput<typeof Uint8ArrayFromHex>`
- `Schema.ByteSize` (interface) → Nothing to declare: write `typeof ByteSize` after `const ByteSize = v.pipe(v.number(), v.integer(), v.minValue(0))`; the value type is `v.InferOutput<typeof ByteSize>`
- `Schema.ByteSize` (const) → `v.pipe(v.number(), v.integer(), v.minValue(0))`
- `Schema.ByteSizeFromString` (interface) → Nothing to declare: write `typeof ByteSizeFromString` after `const ByteSizeFromString = v.pipe(v.string(), v.regex(/^\d+(\.\d+)?\s?(B|kB|MB|GB|KiB|MiB|GiB)$/), v.transform(parseBytes))`; the value type is `v.InferOutput<typeof ByteSizeFromString>`
- `Schema.ByteSizeFromString` (const) → `v.pipe(v.string(), v.regex(/^\d+(\.\d+)?\s?(B|kB|MB|GB|KiB|MiB|GiB)$/), v.transform(parseBytes))`
- `Schema.ByteSizeFromBigInt` (interface) → Nothing to declare: write `typeof ByteSizeFromBigInt` after `const ByteSizeFromBigInt = v.pipe(v.bigint(), v.minValue(0n))`; the value type is `v.InferOutput<typeof ByteSizeFromBigInt>`
- `Schema.ByteSizeFromBigInt` (const) → `v.pipe(v.bigint(), v.minValue(0n))`
- `Schema.ByteSizeFromNumber` (interface) → Nothing to declare: write `typeof ByteSizeFromNumber` after `const ByteSizeFromNumber = v.pipe(v.number(), v.integer(), v.minValue(0))`; the value type is `v.InferOutput<typeof ByteSizeFromNumber>`
- `Schema.ByteSizeFromNumber` (const) → `v.pipe(v.number(), v.integer(), v.minValue(0))`
- `Schema.CauseReason` (interface) → Nothing to declare: write `typeof CauseReason` after `const CauseReason = v.variant("name", [NotFoundWire, ForbiddenWire])`; the value type is `v.InferOutput<typeof CauseReason>`
- `Schema.CauseReasonIso` → `{ name: "NotFound", id }`: a `Tagged` failure is already plain data
- `Schema.CauseReason` (function) → `v.variant("name", [NotFoundWire, ForbiddenWire])`
- `Schema.Cause` (interface) → Nothing to declare: write `typeof Cause` after `const Cause = v.variant("name", [NotFoundWire, ForbiddenWire])`; the value type is `v.InferOutput<typeof Cause>`
- `Schema.CauseIso` → `{ name: "NotFound", id }`
- `Schema.Cause` (function) → `v.variant("name", [NotFoundWire, ForbiddenWire])`
- `Schema.Chunk` (interface) → Nothing to declare: write `typeof Chunk` after `const Chunk = v.array(v.string())`; the value type is `v.InferOutput<typeof Chunk>`
- `Schema.ChunkIso` → `readonly T[]`
- `Schema.Chunk` (function) → `v.array(v.string())`
- `Schema.DateTimeUtc` (interface) → Nothing to declare: write `typeof DateTimeUtc` after `const DateTimeUtc = v.instance(Temporal.Instant)`; the value type is `v.InferOutput<typeof DateTimeUtc>`
- `Schema.DateTimeUtcFromDate` (interface) → Nothing to declare: write `typeof DateTimeUtcFromDate` after `const DateTimeUtcFromDate = v.pipe(v.date(), v.transform((d) => Temporal.Instant.fromEpochMilliseconds(d.getTime())))`; the value type is `v.InferOutput<typeof DateTimeUtcFromDate>`
- `Schema.DateTimeUtcFromString` (interface) → Nothing to declare: write `typeof DateTimeUtcFromString` after `const DateTimeUtcFromString = v.pipe(v.string(), v.isoTimestamp(), v.transform((s) => Temporal.Instant.from(s)))`; the value type is `v.InferOutput<typeof DateTimeUtcFromString>`
- `Schema.DateTimeUtcFromHttpDate` (interface) → Nothing to declare: write `typeof DateTimeUtcFromHttpDate` after `const DateTimeUtcFromHttpDate = v.pipe(v.string(), v.transform((s) => new Date(s)), v.check((d) => !Number.isNaN(d.getTime())))`; the value type is `v.InferOutput<typeof DateTimeUtcFromHttpDate>`
- `Schema.DateTimeUtcFromMillis` (interface) → Nothing to declare: write `typeof DateTimeUtcFromMillis` after `const DateTimeUtcFromMillis = v.pipe(v.number(), v.transform((ms) => Temporal.Instant.fromEpochMilliseconds(ms)))`; the value type is `v.InferOutput<typeof DateTimeUtcFromMillis>`
- `Schema.TimeZoneOffset` (interface) → Nothing to declare: write `typeof TimeZoneOffset` after `const TimeZoneOffset = v.pipe(v.number(), v.integer(), v.minValue(-64_800_000), v.maxValue(64_800_000))`; the value type is `v.InferOutput<typeof TimeZoneOffset>`
- `Schema.TimeZoneNamed` (interface) → Nothing to declare: write `typeof TimeZoneNamed` after `const TimeZoneNamed = v.pipe(v.string(), v.check((z) => Intl.supportedValuesOf("timeZone").includes(z), "unknown time zone"))`; the value type is `v.InferOutput<typeof TimeZoneNamed>`
- `Schema.TimeZoneNamedFromString` (interface) → Nothing to declare: write `typeof TimeZoneNamedFromString` after `const TimeZoneNamedFromString = v.pipe(v.string(), v.check((z) => Intl.supportedValuesOf("timeZone").includes(z), "unknown time zone"))`; the value type is `v.InferOutput<typeof TimeZoneNamedFromString>`
- `Schema.TimeZone` (interface) → Nothing to declare: write `typeof TimeZone` after `const TimeZone = v.union([v.pipe(v.string(), v.regex(/^[+-]\d{2}:\d{2}$/)), v.pipe(v.string(), v.check((z) => Intl.supportedValuesOf("timeZone").includes(z)))])`; the value type is `v.InferOutput<typeof TimeZone>`
- `Schema.TimeZoneFromString` (interface) → Nothing to declare: write `typeof TimeZoneFromString` after `const TimeZoneFromString = v.union([v.pipe(v.string(), v.regex(/^[+-]\d{2}:\d{2}$/)), v.pipe(v.string(), v.check((z) => Intl.supportedValuesOf("timeZone").includes(z)))])`; the value type is `v.InferOutput<typeof TimeZoneFromString>`
- `Schema.DateTimeZoned` (interface) → Nothing to declare: write `typeof DateTimeZoned` after `const DateTimeZoned = v.instance(Temporal.ZonedDateTime)`; the value type is `v.InferOutput<typeof DateTimeZoned>`
- `Schema.DateTimeZonedFromString` (interface) → Nothing to declare: write `typeof DateTimeZonedFromString` after `const DateTimeZonedFromString = v.pipe(v.string(), v.transform((s) => Temporal.ZonedDateTime.from(s)))`; the value type is `v.InferOutput<typeof DateTimeZonedFromString>`
- `Schema.Port` (interface) → Nothing to declare: write `typeof Port` after `const Port = v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(65_535))`; the value type is `v.InferOutput<typeof Port>`
- `Schema.Duration` (interface) → Nothing to declare: write `typeof Duration` after `const Duration = v.pipe(v.number(), v.minValue(0))`; the value type is `v.InferOutput<typeof Duration>`
- `Schema.DurationFromString` (interface) → Nothing to declare: write `typeof DurationFromString` after `const DurationFromString = v.pipe(v.string(), v.transform((s) => ms(s)))`; the value type is `v.InferOutput<typeof DurationFromString>`
- `Schema.DurationFromNanos` (interface) → Nothing to declare: write `typeof DurationFromNanos` after `const DurationFromNanos = v.pipe(v.bigint(), v.transform((ns) => Number(ns / 1_000_000n)))`; the value type is `v.InferOutput<typeof DurationFromNanos>`
- `Schema.DurationFromMillis` (interface) → Nothing to declare: write `typeof DurationFromMillis` after `const DurationFromMillis = v.pipe(v.number(), v.minValue(0))`; the value type is `v.InferOutput<typeof DurationFromMillis>`
- `Schema.DurationFromIsoString` (interface) → Nothing to declare: write `typeof DurationFromIsoString` after `const DurationFromIsoString = v.pipe(v.string(), v.regex(/^-?P(?!$)(\d+Y)?(\d+M)?(\d+W)?(\d+D)?(T(?!$)(\d+H)?(\d+M)?(\d+(\.\d+)?S)?)?$/))`; the value type is `v.InferOutput<typeof DurationFromIsoString>`
- `Schema.Exit` (interface) → Nothing to declare: write `typeof Exit` after `const Exit = v.variant("ok", [v.object({ ok: v.literal(true), value: Value }), v.object({ ok: v.literal(false), error: Failure })])`; the value type is `v.InferOutput<typeof Exit>`
- `Schema.ExitIso` → `Result<A, E>` is already plain data: `{ ok: true, value } | { ok: false, error }`
- `Schema.Exit` (function) → `v.variant("ok", [v.object({ ok: v.literal(true), value: Value }), v.object({ ok: v.literal(false), error: Failure })])`
- `Schema.HashMap` (interface) → Nothing to declare: write `typeof HashMap` after `const HashMap = v.map(v.string(), v.number())`; the value type is `v.InferOutput<typeof HashMap>`
- `Schema.HashMapIso` → `[...map]`
- `Schema.HashMap` (function) → `v.map(v.string(), v.number())`
- `Schema.HashSet` (interface) → Nothing to declare: write `typeof HashSet` after `const HashSet = v.set(v.string())`; the value type is `v.InferOutput<typeof HashSet>`
- `Schema.HashSetIso` → `[...set]`
- `Schema.HashSet` (function) → `v.set(v.string())`
- `Schema.Option` (interface) → Nothing to declare: write `typeof Option` after `const Option = v.optional(v.string())`; the value type is `v.InferOutput<typeof Option>`
- `Schema.OptionIso` → `T | undefined`
- `Schema.Option` (function) → `v.optional(v.string())`
- `Schema.OptionFromNullOr` (interface) → Nothing to declare: write `typeof OptionFromNullOr` after `const OptionFromNullOr = v.pipe(v.nullable(v.string()), v.transform((x) => x ?? undefined))`; the value type is `v.InferOutput<typeof OptionFromNullOr>`
- `Schema.OptionFromNullOr` (function) → `v.pipe(v.nullable(v.string()), v.transform((x) => x ?? undefined))`
- `Schema.OptionFromUndefinedOr` (interface) → Nothing to declare: write `typeof OptionFromUndefinedOr` after `const OptionFromUndefinedOr = v.optional(v.string())`; the value type is `v.InferOutput<typeof OptionFromUndefinedOr>`
- `Schema.OptionFromUndefinedOr` (function) → `v.optional(v.string())`
- `Schema.OptionFromNullishOr` (interface) → Nothing to declare: write `typeof OptionFromNullishOr` after `const OptionFromNullishOr = v.pipe(v.nullish(v.string()), v.transform((x) => x ?? undefined))`; the value type is `v.InferOutput<typeof OptionFromNullishOr>`
- `Schema.OptionFromNullishOr` (function) → `v.pipe(v.nullish(v.string()), v.transform((x) => x ?? undefined))`
- `Schema.OptionFromOptionalKey` (interface) → Nothing to declare: write `typeof OptionFromOptionalKey` after `const OptionFromOptionalKey = v.optional(v.string())`; the value type is `v.InferOutput<typeof OptionFromOptionalKey>`
- `Schema.OptionFromOptionalKey` (function) → `v.optional(v.string())`
- `Schema.OptionFromOptional` (interface) → Nothing to declare: write `typeof OptionFromOptional` after `const OptionFromOptional = v.optional(v.string())`; the value type is `v.InferOutput<typeof OptionFromOptional>`
- `Schema.OptionFromOptional` (function) → `v.optional(v.string())`
- `Schema.OptionFromOptionalNullOr` (interface) → Nothing to declare: write `typeof OptionFromOptionalNullOr` after `const OptionFromOptionalNullOr = v.pipe(v.nullish(v.string()), v.transform((x) => x ?? undefined))`; the value type is `v.InferOutput<typeof OptionFromOptionalNullOr>`
- `Schema.OptionFromOptionalNullOr` (function) → `v.pipe(v.nullish(v.string()), v.transform((x) => x ?? undefined))`
- `Schema.Redacted` (interface) → Nothing to declare: write `typeof Redacted` after `const Redacted = v.pipe(v.string(), v.transform((s) => redacted(s)))`; the value type is `v.InferOutput<typeof Redacted>`
- `Schema.RedactedFromValue` (interface) → Nothing to declare: write `typeof RedactedFromValue` after `const RedactedFromValue = v.pipe(v.string(), v.transform((s) => redacted(s)))`; the value type is `v.InferOutput<typeof RedactedFromValue>`
- `Schema.Result` (interface) → Nothing to declare: write `typeof Result` after `const Result = v.variant("ok", [v.object({ ok: v.literal(true), value: Value }), v.object({ ok: v.literal(false), error: Failure })])`; the value type is `v.InferOutput<typeof Result>`
- `Schema.ResultIso` → `Result<A, E>` is already plain data
- `Schema.Result` (function) → `v.variant("ok", [v.object({ ok: v.literal(true), value: Value }), v.object({ ok: v.literal(false), error: Failure })])`
- `Schema.Class` (interface) → Nothing to declare: the type is inferred from what you write, `const User = v.object({ id: v.string(), name: v.string() }); type User = v.InferOutput<typeof User>;`
- `Schema.makeClassTrusted` → `const user: User = { id, name }` (a typed object literal skips validation by definition)
- `Schema.toRepresentation` → `toJsonSchema(User)`
- `Schema.toCodecJson` (interface) → Nothing to declare: the type is inferred from what you write, `const user = await use(decode(User)(JSON.parse(text)))`
- `Schema.toCodecIso` → `{ ...user, address: { ...user.address, city } }` (or `structuredClone` plus assignment)
- `Schema.StringTree` → Nothing to declare: the type is inferred from what you write, `type StringTree = string | undefined | StringTree[] | { [k: string]: StringTree }`
- `Schema.toCodecStringTree` (interface) → Nothing to declare: the type is inferred from what you write, `await use(decode(Form)(Object.fromEntries(formData)))`
- `Schema.toCodecArrayFromSingle` (interface) → Nothing to declare: the type is inferred from what you write, `v.pipe(v.unknown(), v.transform((x) => (Array.isArray(x) ? x : [x])), v.array(Item))`
- `Schema.toCodecGoJson` (interface) → Nothing to declare: the type is inferred from what you write, `v.pipe(v.nullable(v.array(Item)), v.transform((xs) => xs ?? []))`
- `Schema.toIso` → `{ ...user, address: { ...user.address, city } }` (or `structuredClone` plus assignment)
- `Schema.toIsoSource` → `{ ...user, address: { ...user.address, city } }` (or `structuredClone` plus assignment)
- `Schema.toIsoFocus` → `{ ...user, address: { ...user.address, city } }` (or `structuredClone` plus assignment)
- `Schema.overrideToCodecIso` (interface) → Nothing to declare: the type is inferred from what you write, `{ ...user, address: { ...user.address, city } }`
- `Schema.overrideToCodecIso` (function) → `{ ...user, address: { ...user.address, city } }` (or `structuredClone` plus assignment)
- `Schema.Tree` (type) → Nothing to declare: the type is inferred from what you write, `const tree = <T>(leaf: v.GenericSchema<unknown, T>): v.GenericSchema<unknown, Tree<T>> => v.lazy(() => v.union([leaf, v.array(tree(leaf)), v.record(v.string(), tree(leaf))]))`
- `Schema.TreeRecord` → Nothing to declare: write `typeof TreeRecord` after `const TreeRecord = v.record(v.string(), tree(leaf))`; the value type is `v.InferOutput<typeof TreeRecord>`
- `Schema.Json` (type) → Nothing to declare: write `typeof Json` after `const Json = v.pipe(v.string(), v.parseJson())`; the value type is `v.InferOutput<typeof Json>`
- `Schema.JsonArray` → Nothing to declare: write `typeof JsonArray` after `const JsonArray = v.array(v.pipe(v.string(), v.parseJson()))`; the value type is `v.InferOutput<typeof JsonArray>`
- `Schema.JsonObject` (interface) → Nothing to declare: write `typeof JsonObject` after `const JsonObject = v.record(v.string(), v.pipe(v.string(), v.parseJson()))`; the value type is `v.InferOutput<typeof JsonObject>`
- `Schema.MutableJson` (type) → Nothing to declare: write `typeof MutableJson` after `const MutableJson = v.pipe(v.string(), v.parseJson())`; the value type is `v.InferOutput<typeof MutableJson>`
- `Schema.MutableJsonArray` → Nothing to declare: write `typeof MutableJsonArray` after `const MutableJsonArray = v.array(v.pipe(v.string(), v.parseJson()))`; the value type is `v.InferOutput<typeof MutableJsonArray>`
- `Schema.MutableJsonObject` → Nothing to declare: write `typeof MutableJsonObject` after `const MutableJsonObject = v.record(v.string(), v.pipe(v.string(), v.parseJson()))`; the value type is `v.InferOutput<typeof MutableJsonObject>`

**The platform already does it** (`platform`, 4)

- `Schema.overrideToFormatter` → `JSON.stringify(value, null, 2)`
- `Schema.toFormatter` → `JSON.stringify(value, null, 2)`; for values that may hold bigint or cycles (`JSON.stringify` throws on both): `util.inspect(value, { depth: 4 })` or a safe replacer
- `Schema.overrideToEquivalence` → `util.isDeepStrictEqual(a, b)`
- `Schema.toEquivalence` → `util.isDeepStrictEqual(a, b)`

**An open standard covers it** (`standard`, 224)

- `Schema.MakeOptions` → Validator parse options, e.g. `User.parse(input, { reportInput: false })`
- `Schema.BottomWithoutNew` → `StandardSchemaV1<Input, Output>` from `@standard-schema/spec`
- `Schema.Bottom` → `StandardSchemaV1<Input, Output>`
- `Schema.BottomLazyWithoutNew` → `StandardSchemaV1<Input, Output>`
- `Schema.BottomLazy` → `StandardSchemaV1<Input, Output>`
- `Schema.declareConstructor` (function) → `const boxOf = <T>(item: StandardSchemaV1<unknown, T>) => v.custom<Box<T>>((x) => x instanceof Box)`
- `Schema.declare` (function) → `v.custom<Money>((x) => x instanceof Money)`
- `Schema.annotate` → `v.pipe(v.string(), v.metadata({ title: "Email", description: "Login address" }))`
- `Schema.annotateEncoded` → `v.pipe(v.string(), v.metadata({ description: "ISO date on the wire" }), v.transform((s) => new Date(s)))`
- `Schema.annotateKey` → `v.object({ email: v.pipe(v.string(), v.description("Login address")) })`
- `Schema.Top` → `StandardSchemaV1` (any schema)
- `Schema.Constraint` → `<S extends StandardSchemaV1>(schema: S) => …`
- `Schema.ConstraintCodec` → `<S extends StandardSchemaV1<Wire, Value>>(schema: S) => …`
- `Schema.ConstraintDecoder` → `<S extends StandardSchemaV1<unknown, Value>>(schema: S) => …`
- `Schema.Schema` (namespace) → `v.InferOutput<typeof User>` (output), `v.InferInput<typeof User>` (input); validator-neutral: `StandardSchemaV1.InferOutput<typeof User>`
- `Schema.Schema` (interface) → `StandardSchemaV1<unknown, User>`
- `Schema.Codec` (namespace) → `StandardSchemaV1.InferInput<typeof User>` / `StandardSchemaV1.InferOutput<typeof User>`
- `Schema.Codec` (interface) → `StandardSchemaV1<UserWire, User>` for the decode side; encode side: Q-C08-11
- `Schema.Decoder` → `StandardSchemaV1<unknown, User>`, or after `decode`: `(input: unknown) => Op<User, ParseError>`
- `Schema.is` → `!("issues" in (await User["~standard"].validate(x)))`
- `Schema.asserts` → `const user = v.parse(User, x)`
- `Schema.decodeUnknownResult` → `const r = await User["~standard"].validate(input)`
- `Schema.decodeResult` → `const r = await User["~standard"].validate(input)`
- `Schema.decodeUnknownSync` → `const user = v.parse(User, input)`
- `Schema.decodeSync` → `const user = v.parse(User, input)`
- `Schema.isSchema` → `typeof (x as any)?.["~standard"]?.validate === "function"`
- `Schema.optionalKey` (const) → `v.object({ nick: v.optional(v.string()) })`
- `Schema.requiredKey` → `v.required(v.object({ nick: v.optional(v.string()) }))`
- `Schema.optional` (const) → `v.object({ nick: v.optional(v.string()) })`
- `Schema.required` → `v.required(v.object({ nick: v.optional(v.string()) }))`
- `Schema.toType` (const) → `type User = v.InferOutput<typeof UserSchema>`
- `Schema.toEncoded` (const) → `type UserWire = v.InferInput<typeof UserSchema>`
- `Schema.Literal` (function) → `v.literal("active")`
- `Schema.TemplateLiteral` (function) → `v.pipe(v.string(), v.regex(/^user_-?\d+(?:\.\d+)?$/))`
- `Schema.TemplateLiteralParser` (function) → `v.pipe(v.string(), v.regex(/^user_(\d+)$/), v.transform((s) => ["user_", Number(s.slice(5))] as const))`
- `Schema.Enum` (function) → `v.enum(Direction)`
- `Schema.Never` (const) → `v.never()`
- `Schema.Any` (const) → `v.any()`
- `Schema.Unknown` (const) → `v.unknown()`
- `Schema.Null` (const) → `v.null()`
- `Schema.Undefined` (const) → `v.undefined()`
- `Schema.String` (const) → `v.string()`
- `Schema.StringForLiteralAutocomplete` (const) → `v.string() as unknown as StandardSchemaV1<unknown, "asc" | "desc" | (string & {})>`
- `Schema.Number` (const) → `v.number()`
- `Schema.Boolean` (const) → `v.boolean()`
- `Schema.Symbol` (const) → `v.symbol()`
- `Schema.BigInt` (const) → `v.bigint()`
- `Schema.Void` (const) → `v.void()`
- `Schema.ObjectKeyword` (const) → `v.custom<object>((x) => (typeof x === "object" && x !== null) || typeof x === "function")`
- `Schema.UniqueSymbol` (function) → `v.custom<typeof marker>((x) => x === marker)`
- `Schema.Struct` (function) → `v.object({ id: v.string(), age: v.number() })`
- `Schema.fieldsAssign` → `Base.extend({ createdAt: v.date() })`
- `Schema.encodeKeys` (function) → `v.pipe(v.object({ user_id: v.string() }), v.transform(({ user_id }) => ({ userId: user_id })))`
- `Schema.extendTo` → `Base.transform((u) => ({ ...u, displayName: u.first + " " + u.last }))`
- `Schema.Record` (function) → `v.record(v.string(), v.number())`
- `Schema.StructWithRest` (function) → `v.objectWithRest({ id: v.string() }, v.number())`
- `Schema.Tuple` (function) → `v.tuple([v.string(), v.number()])`
- `Schema.TupleWithRest` (function) → `v.tupleWithRest([v.string()], v.number())`
- `Schema.Array` → `v.array(v.string())`
- `Schema.withArrayLengthConstraints` → `v.pipe(v.array(v.string()), v.minLength(1), v.maxLength(10))`
- `Schema.NonEmptyArray` (const) → `v.pipe(v.array(v.string()), v.minLength(1))`
- `Schema.ArrayEnsure` (function) → `v.pipe(v.unknown(), v.transform((x) => (Array.isArray(x) ? x : [x])), v.array(v.string()))`
- `Schema.UniqueArray` (function) → `v.pipe(v.array(v.string()), v.check((xs) => new Set(xs).size === xs.length, "duplicates"))`
- `Schema.Union` (function) → `v.union([v.string(), v.number()])`
- `Schema.Literals` (function) → `v.picklist(["draft", "active", "closed"])`
- `Schema.NullOr` (const) → `v.nullable(v.string())`
- `Schema.UndefinedOr` (const) → `v.optional(v.string())`
- `Schema.NullishOr` (const) → `v.nullish(v.string())`
- `Schema.suspend` (function) → `const Node: v.GenericSchema<unknown, Node> = v.lazy(() => v.object({ value: v.number(), children: v.array(Node) }))`
- `Schema.check` → `v.pipe(v.number(), v.check((n) => n % 2 === 0, "must be even"))`
- `Schema.refine` (function) → `v.pipe(v.string(), v.check((s): s is `${number}px` => /^\d+px$/.test(s)))`
- `Schema.brand` (function) → `v.pipe(v.string(), v.uuid(), v.brand("UserId"))`
- `Schema.fromBrand` → `v.pipe(v.string(), v.uuid(), v.brand("UserId"))`
- `Schema.catchDecoding` → `v.fallback(v.number(), 0)`
- `Schema.catchDecodingWithContext` → `v.fallback(v.number(), 0)`
- `Schema.decodeTo` (function) → `v.pipe(v.string(), v.pipe(v.unknown(), v.transform(Number), v.number()), v.pipe(v.number(), v.integer()))`
- `Schema.linkDecoding` → `v.pipe(v.string(), v.transform((s) => s.split(",")))`
- `Schema.TrueLiterals` → `v.pipe(v.picklist(['true', 'false', '1', '0', 'yes', 'no', 'on', 'off']), v.transform((s) => ['true', '1', 'yes', 'on'].includes(s)))`
- `Schema.FalseLiterals` → `v.pipe(v.picklist(['true', 'false', '1', '0', 'yes', 'no', 'on', 'off']), v.transform((s) => ['true', '1', 'yes', 'on'].includes(s)))`
- `Schema.BooleanLiterals` → `v.pipe(v.picklist(['true', 'false', '1', '0', 'yes', 'no', 'on', 'off']), v.transform((s) => ['true', '1', 'yes', 'on'].includes(s)))`
- `Schema.decode` → `v.pipe(v.string(), v.transform((s) => s.split(",")))`
- `Schema.withConstructorDefault` (function) → `v.object({ role: v.optional(v.string(), "member") })`
- `Schema.DecodingDefaultOptions` → `v.optional(S, value)` vs `.prefault(value)` (default applied before or after parsing)
- `Schema.withDecodingDefaultKey` (function) → `v.object({ role: v.optional(v.string(), "member") })`
- `Schema.withDecodingDefaultTypeKey` (function) → `v.object({ role: v.optional(v.string(), "member") })`
- `Schema.withDecodingDefault` (function) → `v.object({ role: v.optional(v.string(), "member") })`
- `Schema.withDecodingDefaultType` (function) → `v.object({ role: v.optional(v.string(), "member") })`
- `Schema.tag` (function) → `v.literal("Circle")`
- `Schema.tagDefaultOmit` → `v.optional(v.literal("Circle"), "Circle")`
- `Schema.TaggedStruct` (function) → `v.object({ kind: v.literal("Circle"), radius: v.number() })`
- `Schema.toTaggedUnion` (function) → `v.variant("kind", [Circle, Square])`
- `Schema.TaggedUnion` (function) → `v.variant("kind", [Circle, Square])`
- `Schema.Opaque` (function) → `const UserSchema = v.object({ id: v.string() }); interface User extends v.InferOutput<typeof UserSchema> {}`
- `Schema.instanceOf` (function) → `v.instance(Date)`
- `Schema.link` → `v.pipe(v.string(), v.transform((s) => s.split(",")))`
- `Schema.makeFilter` → `v.pipe(v.string(), v.check((s) => s.length % 2 === 0, "even length expected"))`
- `Schema.FilterIssue` → The issue you report from a refinement: `ctx.addIssue({ message, path })`, or the message string of `v.check(pred, message)`
- `Schema.FilterOutput` → `boolean` returned from `v.check((x) => …)`
- `Schema.makeFilterGroup` → `v.pipe(v.string(), v.minLength(8), v.regex(/[A-Z]/), v.regex(/\d/))`
- `Schema.isTrimmed` → `v.pipe(v.string(), v.check((s) => s === s.trim(), "untrimmed"))`
- `Schema.isPattern` → `v.pipe(v.string(), v.regex(/^[a-z0-9-]+$/))`
- `Schema.isStringFinite` → `v.pipe(v.string(), v.check((s) => s.trim() !== "" && Number.isFinite(Number(s))))`
- `Schema.isStringBigInt` → `v.pipe(v.string(), v.regex(/^-?\d+$/))`
- `Schema.isStringSymbol` → `v.pipe(v.string(), v.regex(/^Symbol\((.*)\)$/))`
- `Schema.isUUID` → `v.uuid()`
- `Schema.isGUID` → `v.pipe(v.string(), v.uuid())`
- `Schema.isULID` → `v.ulid()`
- `Schema.isAscii` → `v.pipe(v.string(), v.regex(/^[\x00-\x7F]*$/))`
- `Schema.isBase64` → `v.base64()`
- `Schema.isBase64Url` → `v.pipe(v.string(), v.regex(/^[A-Za-z0-9_-]*={0,2}$/))`
- `Schema.isStartingWith` → `v.pipe(v.string(), v.startsWith("sk_"))`
- `Schema.isEndingWith` → `v.pipe(v.string(), v.endsWith(".json"))`
- `Schema.isIncluding` → `v.pipe(v.string(), v.includes("@"))`
- `Schema.isUppercased` → `v.pipe(v.string(), v.check((s) => s === s.toUpperCase(), 'must be upper case'))`
- `Schema.isLowercased` → `v.pipe(v.string(), v.check((s) => s === s.toLowerCase(), 'must be lower case'))`
- `Schema.isCapitalized` → `v.pipe(v.string(), v.check((s) => s[0] === s[0]?.toUpperCase()))`
- `Schema.isUncapitalized` → `v.pipe(v.string(), v.check((s) => s[0] === s[0]?.toLowerCase()))`
- `Schema.Finite` (const) → `v.pipe(v.number(), v.finite())`
- `Schema.isFinite` → `v.pipe(v.number(), v.finite())`
- `Schema.isGreaterThan` → `v.pipe(v.number(), v.gtValue(0))`
- `Schema.isGreaterThanOrEqualTo` → `v.pipe(v.number(), v.minValue(0))`
- `Schema.isLessThan` → `v.pipe(v.number(), v.ltValue(100))`
- `Schema.isLessThanOrEqualTo` → `v.pipe(v.number(), v.maxValue(100))`
- `Schema.isBetween` → `v.pipe(v.number(), v.minValue(1), v.maxValue(100))`
- `Schema.isMultipleOf` → `v.pipe(v.number(), v.multipleOf(5))`
- `Schema.isInt` → `v.pipe(v.number(), v.integer())`
- `Schema.Int` (const) → `v.pipe(v.number(), v.integer())`
- `Schema.Natural` (const) → `v.pipe(v.number(), v.integer(), v.minValue(0))`
- `Schema.isInt32` → `v.pipe(v.number(), v.integer(), v.minValue(-(2 ** 31)), v.maxValue(2 ** 31 - 1))`
- `Schema.isUint32` → `v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(2 ** 32 - 1))`
- `Schema.isGreaterThanDate` → `v.pipe(v.date(), v.check((d) => d > after))`
- `Schema.isGreaterThanOrEqualToDate` → `v.pipe(v.date(), v.minValue(from))`
- `Schema.isLessThanDate` → `v.pipe(v.date(), v.check((d) => d < before))`
- `Schema.isLessThanOrEqualToDate` → `v.pipe(v.date(), v.maxValue(to))`
- `Schema.isBetweenDate` → `v.pipe(v.date(), v.minValue(from), v.maxValue(to))`
- `Schema.isGreaterThanBigInt` → `v.pipe(v.bigint(), v.gtValue(0n))`
- `Schema.isGreaterThanOrEqualToBigInt` → `v.pipe(v.bigint(), v.minValue(0n))`
- `Schema.isLessThanBigInt` → `v.pipe(v.bigint(), v.ltValue(100n))`
- `Schema.isLessThanOrEqualToBigInt` → `v.pipe(v.bigint(), v.maxValue(100n))`
- `Schema.isBetweenBigInt` → `v.pipe(v.bigint(), v.minValue(1n), v.maxValue(100n))`
- `Schema.isMinLength` → `v.pipe(v.string(), v.minLength(3))`
- `Schema.isNonEmpty` → `v.pipe(v.array(v.string()), v.minLength(1))`
- `Schema.isMaxLength` → `v.pipe(v.string(), v.maxLength(64))`
- `Schema.isBetweenLength` → `v.pipe(v.string(), v.minLength(3), v.maxLength(64))`
- `Schema.isMinCodePoints` → `v.pipe(v.string(), v.check((s) => [...s].length >= 3))`
- `Schema.isMaxCodePoints` → `v.pipe(v.string(), v.check((s) => [...s].length <= 64))`
- `Schema.isBetweenCodePoints` → `v.pipe(v.string(), v.check((s) => { const n = [...s].length; return n >= 3 && n <= 64; }))`
- `Schema.isMinSize` → `v.pipe(v.set(v.string()), v.minSize(1))`
- `Schema.isMaxSize` → `v.pipe(v.set(v.string()), v.maxSize(10))`
- `Schema.isBetweenSize` → `v.pipe(v.set(v.string()), v.minSize(1), v.maxSize(10))`
- `Schema.isMinProperties` → `v.pipe(v.record(v.string(), v.unknown()), v.check((o) => Object.keys(o).length >= 1))`
- `Schema.isMaxProperties` → `v.pipe(v.record(v.string(), v.unknown()), v.check((o) => Object.keys(o).length <= 20))`
- `Schema.isBetweenProperties` → `v.pipe(v.record(v.string(), v.unknown()), v.check((o) => { const n = Object.keys(o).length; return n >= 1 && n <= 20; }))`
- `Schema.isPropertyNames` → `v.record(v.pipe(v.string(), v.regex(/^[a-z_]+$/)), v.unknown())`
- `Schema.isUnique` → `v.pipe(v.array(v.string()), v.check((xs) => new Set(xs).size === xs.length, "duplicates"))`
- `Schema.isUniqueKey` → `v.pipe(v.array(Item), v.check((xs) => new Set(xs.map((x) => x.id)).size === xs.length, "duplicate id"))`
- `Schema.NonEmptyString` (const) → `v.pipe(v.string(), v.minLength(1))`
- `Schema.Char` (const) → `v.pipe(v.string(), v.length(1))`
- `Schema.ErrorInstance` (function) → `v.instance(Error)`
- `Schema.Defect` (function) → `v.pipe(v.unknown(), v.transform((e) => (e instanceof Error ? { name: e.name, message: e.message } : { message: String(e) })))`
- `Schema.ReadonlyMap` → `v.map(v.string(), v.number())`
- `Schema.ReadonlySet` → `v.set(v.string())`
- `Schema.RegExp` (const) → `v.instance(RegExp)`
- `Schema.URL` (const) → `v.instance(URL)`
- `Schema.URLFromString` (const) → `v.pipe(v.string(), v.url(), v.transform((s) => new URL(s)))`
- `Schema.Date` (const) → `v.date()`
- `Schema.DateFromString` (const) → `v.pipe(v.string(), v.isoTimestamp(), v.transform((s) => new Date(s)))`
- `Schema.DateFromMillis` (const) → `v.pipe(v.number(), v.transform((ms) => new Date(ms)))`
- `Schema.fromJsonString` (function) → `v.pipe(v.string(), v.transform((s) => JSON.parse(s)), Payload)`
- `Schema.UnknownFromJsonString` → `v.pipe(v.string(), v.transform((s): unknown => JSON.parse(s)))`
- `Schema.File` (const) → `v.file()`
- `Schema.FormData` (const) → `v.instance(FormData)`
- `Schema.fromFormData` (function) → `decode(SignupForm)(Object.fromEntries(formData))`
- `Schema.URLSearchParams` (const) → `v.instance(URLSearchParams)`
- `Schema.fromURLSearchParams` (function) → `decode(Query)(Object.fromEntries(url.searchParams))`
- `Schema.NumberFromString` (const) → `v.pipe(v.unknown(), v.transform(Number), v.number())`
- `Schema.FiniteFromString` (const) → `v.pipe(v.unknown(), v.transform(Number), v.number(), v.finite())`
- `Schema.BigIntFromString` (const) → `v.pipe(v.unknown(), v.transform((x) => BigInt(x as string)), v.bigint())`
- `Schema.Trimmed` (const) → `v.pipe(v.string(), v.check((s) => s === s.trim(), "untrimmed"))`
- `Schema.Trim` (const) → `v.pipe(v.string(), v.trim())`
- `Schema.StringFromBase64` (const) → `v.pipe(v.string(), v.base64(), v.transform((s) => new TextDecoder().decode(Uint8Array.fromBase64(s))))`
- `Schema.StringFromBase64Url` (const) → `v.pipe(v.string(), v.regex(/^[A-Za-z0-9_-]*={0,2}$/), v.transform((s) => new TextDecoder().decode(Uint8Array.fromBase64(s, { alphabet: "base64url" }))))`
- `Schema.StringFromHex` (const) → `v.pipe(v.string(), v.hexadecimal(), v.transform((s) => new TextDecoder().decode(Uint8Array.fromHex(s))))`
- `Schema.StringFromUriComponent` (const) → `v.pipe(v.string(), v.transform((s) => decodeURIComponent(s)))`
- `Schema.PropertyKey` → `v.union([v.string(), v.number(), v.symbol()])`
- `Schema.StandardSchemaV1FailureResult` → `v.object({ issues: v.array(v.object({ message: v.string(), path: v.optional(v.array(v.unknown())) })) })`
- `Schema.BooleanFromBit` (const) → `v.pipe(v.union([v.literal(0), v.literal(1)]), v.transform((bit) => bit === 1))`
- `Schema.Uint8Array` (const) → `v.instance(Uint8Array)`
- `Schema.Uint8ArrayFromBase64` (const) → `v.pipe(v.string(), v.base64(), v.transform((s) => Uint8Array.fromBase64(s)))`
- `Schema.Uint8ArrayFromBase64Url` (const) → `v.pipe(v.string(), v.regex(/^[A-Za-z0-9_-]*={0,2}$/), v.transform((s) => Uint8Array.fromBase64(s, { alphabet: "base64url" })))`
- `Schema.Uint8ArrayFromHex` (const) → `v.pipe(v.string(), v.hexadecimal(), v.transform((s) => Uint8Array.fromHex(s)))`
- `Schema.DateTimeUtc` (const) → `v.instance(Temporal.Instant)`
- `Schema.DateTimeUtcFromDate` (const) → `v.pipe(v.date(), v.transform((d) => Temporal.Instant.fromEpochMilliseconds(d.getTime())))`
- `Schema.DateTimeUtcFromString` (const) → `v.pipe(v.string(), v.isoTimestamp(), v.transform((s) => Temporal.Instant.from(s)))`
- `Schema.DateTimeUtcFromHttpDate` (const) → `v.pipe(v.string(), v.transform((s) => new Date(s)), v.check((d) => !Number.isNaN(d.getTime())))`
- `Schema.DateTimeUtcFromMillis` (const) → `v.pipe(v.number(), v.transform((ms) => Temporal.Instant.fromEpochMilliseconds(ms)))`
- `Schema.TimeZoneOffset` (const) → `v.pipe(v.number(), v.integer(), v.minValue(-64_800_000), v.maxValue(64_800_000))`
- `Schema.TimeZoneNamed` (const) → `v.pipe(v.string(), v.check((z) => Intl.supportedValuesOf("timeZone").includes(z), "unknown time zone"))`
- `Schema.TimeZoneNamedFromString` (const) → `v.pipe(v.string(), v.check((z) => Intl.supportedValuesOf("timeZone").includes(z), "unknown time zone"))`
- `Schema.TimeZone` (const) → `v.union([v.pipe(v.string(), v.regex(/^[+-]\d{2}:\d{2}$/)), v.pipe(v.string(), v.check((z) => Intl.supportedValuesOf("timeZone").includes(z)))])`
- `Schema.TimeZoneFromString` (const) → `v.union([v.pipe(v.string(), v.regex(/^[+-]\d{2}:\d{2}$/)), v.pipe(v.string(), v.check((z) => Intl.supportedValuesOf("timeZone").includes(z)))])`
- `Schema.DateTimeZoned` (const) → `v.instance(Temporal.ZonedDateTime)`
- `Schema.DateTimeZonedFromString` (const) → `v.pipe(v.string(), v.transform((s) => Temporal.ZonedDateTime.from(s)))`
- `Schema.Port` (const) → `v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(65_535))`
- `Schema.Duration` (const) → `v.pipe(v.number(), v.minValue(0))`
- `Schema.DurationFromString` (const) → `v.pipe(v.string(), v.transform((s) => ms(s)))`
- `Schema.DurationFromNanos` (const) → `v.pipe(v.bigint(), v.transform((ns) => Number(ns / 1_000_000n)))`
- `Schema.DurationFromMillis` (const) → `v.pipe(v.number(), v.minValue(0))`
- `Schema.DurationFromIsoString` (const) → `v.pipe(v.string(), v.regex(/^-?P(?!$)(\d+Y)?(\d+M)?(\d+W)?(\d+D)?(T(?!$)(\d+H)?(\d+M)?(\d+(\.\d+)?S)?)?$/))`
- `Schema.Class` (const) → `const User = v.object({ id: v.string(), name: v.string() }); type User = v.InferOutput<typeof User>;`
- `Schema.TaggedClass` → `const Circle = v.object({ kind: v.literal("Circle"), radius: v.number() }); type Circle = v.InferOutput<typeof Circle>;`
- `Schema.ToJsonSchemaOptions` → `{ target: "draft-2020-12" }` passed to the JSON Schema emitter
- `Schema.toJsonSchemaDocument` → `toJsonSchema(User, { target: "draft-2020-12" })`
- `Schema.toCodecJson` (const) → `const user = await use(decode(User)(JSON.parse(text)))`
- `Schema.toCodecStringTree` (const) → `await use(decode(Form)(Object.fromEntries(formData)))`
- `Schema.toCodecArrayFromSingle` (const) → `v.pipe(v.unknown(), v.transform((x) => (Array.isArray(x) ? x : [x])), v.array(Item))`
- `Schema.toCodecGoJson` (const) → `v.pipe(v.nullable(v.array(Item)), v.transform((xs) => xs ?? []))`
- `Schema.Tree` (function) → `const tree = <T>(leaf: v.GenericSchema<unknown, T>): v.GenericSchema<unknown, Tree<T>> => v.lazy(() => v.union([leaf, v.array(tree(leaf)), v.record(v.string(), tree(leaf))]))`
- `Schema.Json` (const) → `v.pipe(v.string(), v.parseJson())`
- `Schema.JsonObject` (const) → `v.record(v.string(), v.pipe(v.string(), v.parseJson()))`
- `Schema.MutableJson` (const) → `v.pipe(v.string(), v.parseJson())`
- `Schema.resolveAnnotations` → `v.getMetadata(schema)`
- `Schema.resolveAnnotationsKey` → `v.getMetadata(schema)`
- `Schema.Annotations` → `v.metadata({ title, description, examples })` on the schema; the metadata type is the validator's

**Not a better-effect job; use this** (`out-of-scope`, 235)

- `Schema.isGreaterThanBigDecimal` → `v.pipe(v.string(), v.check((s) => new Decimal(s).gt(min)))`
- `Schema.isGreaterThanOrEqualToBigDecimal` → `v.pipe(v.string(), v.check((s) => new Decimal(s).gte(min)))`
- `Schema.isLessThanBigDecimal` → `v.pipe(v.string(), v.check((s) => new Decimal(s).lt(max)))`
- `Schema.isLessThanOrEqualToBigDecimal` → `v.pipe(v.string(), v.check((s) => new Decimal(s).lte(max)))`
- `Schema.isBetweenBigDecimal` → `v.pipe(v.string(), v.check((s) => { const d = new Decimal(s); return d.gte(min) && d.lte(max); }))`
- `Schema.BigDecimal` (interface) → Nothing to declare: write `typeof BigDecimal` after `const BigDecimal = v.custom<Decimal>((x) => x instanceof Decimal)`; the value type is `v.InferOutput<typeof BigDecimal>`
- `Schema.BigDecimal` (const) → `v.custom<Decimal>((x) => x instanceof Decimal)`
- `Schema.BigDecimalFromString` (interface) → Nothing to declare: write `typeof BigDecimalFromString` after `const BigDecimalFromString = v.pipe(v.string(), v.regex(/^-?\d+(\.\d+)?$/), v.transform((s) => new Decimal(s)))`; the value type is `v.InferOutput<typeof BigDecimalFromString>`
- `Schema.BigDecimalFromString` (const) → `v.pipe(v.string(), v.regex(/^-?\d+(\.\d+)?$/), v.transform((s) => new Decimal(s)))`
- `Schema.Rational` (interface) → Nothing to declare: write `typeof Rational` after `const Rational = v.object({ numerator: v.bigint(), denominator: v.pipe(v.bigint(), v.check((d) => d !== 0n)) })`; the value type is `v.InferOutput<typeof Rational>`
- `Schema.Rational` (const) → `v.object({ numerator: v.bigint(), denominator: v.pipe(v.bigint(), v.check((d) => d !== 0n)) })`
- `Schema.RationalFromString` (interface) → Nothing to declare: write `typeof RationalFromString` after `const RationalFromString = v.pipe(v.string(), v.regex(/^-?\d+\/\d+$/), v.transform((s) => { const [n, d] = s.split("/"); return { numerator: BigInt(n), denominator: BigInt(d) }; }))`; the value type is `v.InferOutput<typeof RationalFromString>`
- `Schema.RationalFromString` (const) → `v.pipe(v.string(), v.regex(/^-?\d+\/\d+$/), v.transform((s) => { const [n, d] = s.split("/"); return { numerator: BigInt(n), denominator: BigInt(d) }; }))`
- `Schema.MacAddress` (interface) → Nothing to declare: write `typeof MacAddress` after `const MacAddress = v.mac()`; the value type is `v.InferOutput<typeof MacAddress>`
- `Schema.MacAddress` (const) → `v.mac()`
- `Schema.MacAddressFromString` (interface) → Nothing to declare: write `typeof MacAddressFromString` after `const MacAddressFromString = v.mac()`; the value type is `v.InferOutput<typeof MacAddressFromString>`
- `Schema.MacAddressFromString` (const) → `v.mac()`
- `Schema.Ipv4Address` (interface) → Nothing to declare: write `typeof Ipv4Address` after `const Ipv4Address = v.ipv4()`; the value type is `v.InferOutput<typeof Ipv4Address>`
- `Schema.Ipv4Address` (const) → `v.ipv4()`
- `Schema.Ipv4AddressFromString` (interface) → Nothing to declare: write `typeof Ipv4AddressFromString` after `const Ipv4AddressFromString = v.ipv4()`; the value type is `v.InferOutput<typeof Ipv4AddressFromString>`
- `Schema.Ipv4AddressFromString` (const) → `v.ipv4()`
- `Schema.Ipv6Address` (interface) → Nothing to declare: write `typeof Ipv6Address` after `const Ipv6Address = v.ipv6()`; the value type is `v.InferOutput<typeof Ipv6Address>`
- `Schema.Ipv6Address` (const) → `v.ipv6()`
- `Schema.Ipv6AddressFromString` (interface) → Nothing to declare: write `typeof Ipv6AddressFromString` after `const Ipv6AddressFromString = v.ipv6()`; the value type is `v.InferOutput<typeof Ipv6AddressFromString>`
- `Schema.Ipv6AddressFromString` (const) → `v.ipv6()`
- `Schema.IpAddress` (interface) → Nothing to declare: write `typeof IpAddress` after `const IpAddress = v.union([v.ipv4(), v.ipv6()])`; the value type is `v.InferOutput<typeof IpAddress>`
- `Schema.IpAddress` (const) → `v.union([v.ipv4(), v.ipv6()])`
- `Schema.IpAddressFromString` (interface) → Nothing to declare: write `typeof IpAddressFromString` after `const IpAddressFromString = v.union([v.ipv4(), v.ipv6()])`; the value type is `v.InferOutput<typeof IpAddressFromString>`
- `Schema.IpAddressFromString` (const) → `v.union([v.ipv4(), v.ipv6()])`
- `Schema.IpMulticastAddress` (interface) → Nothing to declare: write `typeof IpMulticastAddress` after `const IpMulticastAddress = v.pipe(v.union([v.ipv4(), v.ipv6()]), v.check((s) => ipaddr.parse(s).range() === "multicast"))`; the value type is `v.InferOutput<typeof IpMulticastAddress>`
- `Schema.IpMulticastAddress` (const) → `v.pipe(v.union([v.ipv4(), v.ipv6()]), v.check((s) => ipaddr.parse(s).range() === "multicast"))`
- `Schema.IpMulticastAddressFromString` (interface) → Nothing to declare: write `typeof IpMulticastAddressFromString` after `const IpMulticastAddressFromString = v.pipe(v.union([v.ipv4(), v.ipv6()]), v.check((s) => ipaddr.parse(s).range() === "multicast"))`; the value type is `v.InferOutput<typeof IpMulticastAddressFromString>`
- `Schema.IpMulticastAddressFromString` (const) → `v.pipe(v.union([v.ipv4(), v.ipv6()]), v.check((s) => ipaddr.parse(s).range() === "multicast"))`
- `Schema.MacMulticastAddress` (interface) → Nothing to declare: write `typeof MacMulticastAddress` after `const MacMulticastAddress = v.pipe(v.string(), v.mac48(), v.check((m) => (Number.parseInt(m.slice(0, 2), 16)) & 1) === 1)`; the value type is `v.InferOutput<typeof MacMulticastAddress>`
- `Schema.MacMulticastAddress` (const) → `v.pipe(v.string(), v.mac48(), v.check((m) => (Number.parseInt(m.slice(0, 2), 16)) & 1) === 1)`
- `Schema.MacMulticastAddressFromString` (interface) → Nothing to declare: write `typeof MacMulticastAddressFromString` after `const MacMulticastAddressFromString = v.pipe(v.string(), v.mac48(), v.check((m) => (Number.parseInt(m.slice(0, 2), 16)) & 1) === 1)`; the value type is `v.InferOutput<typeof MacMulticastAddressFromString>`
- `Schema.MacMulticastAddressFromString` (const) → `v.pipe(v.string(), v.mac48(), v.check((m) => (Number.parseInt(m.slice(0, 2), 16)) & 1) === 1)`
- `Schema.IpUnicastAddress` (interface) → Nothing to declare: write `typeof IpUnicastAddress` after `const IpUnicastAddress = v.pipe(v.union([v.ipv4(), v.ipv6()]), v.check((s) => ipaddr.parse(s).range() === "unicast"))`; the value type is `v.InferOutput<typeof IpUnicastAddress>`
- `Schema.IpUnicastAddress` (const) → `v.pipe(v.union([v.ipv4(), v.ipv6()]), v.check((s) => ipaddr.parse(s).range() === "unicast"))`
- `Schema.IpUnicastAddressFromString` (interface) → Nothing to declare: write `typeof IpUnicastAddressFromString` after `const IpUnicastAddressFromString = v.pipe(v.union([v.ipv4(), v.ipv6()]), v.check((s) => ipaddr.parse(s).range() === "unicast"))`; the value type is `v.InferOutput<typeof IpUnicastAddressFromString>`
- `Schema.IpUnicastAddressFromString` (const) → `v.pipe(v.union([v.ipv4(), v.ipv6()]), v.check((s) => ipaddr.parse(s).range() === "unicast"))`
- `Schema.MacUnicastAddress` (interface) → Nothing to declare: write `typeof MacUnicastAddress` after `const MacUnicastAddress = v.pipe(v.string(), v.mac48(), v.check((m) => (Number.parseInt(m.slice(0, 2), 16)) & 1) === 0)`; the value type is `v.InferOutput<typeof MacUnicastAddress>`
- `Schema.MacUnicastAddress` (const) → `v.pipe(v.string(), v.mac48(), v.check((m) => (Number.parseInt(m.slice(0, 2), 16)) & 1) === 0)`
- `Schema.MacUnicastAddressFromString` (interface) → Nothing to declare: write `typeof MacUnicastAddressFromString` after `const MacUnicastAddressFromString = v.pipe(v.string(), v.mac48(), v.check((m) => (Number.parseInt(m.slice(0, 2), 16)) & 1) === 0)`; the value type is `v.InferOutput<typeof MacUnicastAddressFromString>`
- `Schema.MacUnicastAddressFromString` (const) → `v.pipe(v.string(), v.mac48(), v.check((m) => (Number.parseInt(m.slice(0, 2), 16)) & 1) === 0)`
- `Schema.Ipv4BroadcastAddress` (interface) → Nothing to declare: write `typeof Ipv4BroadcastAddress` after `const Ipv4BroadcastAddress = v.literal("255.255.255.255")`; the value type is `v.InferOutput<typeof Ipv4BroadcastAddress>`
- `Schema.Ipv4BroadcastAddress` (const) → `v.literal("255.255.255.255")`
- `Schema.Ipv4BroadcastAddressFromString` (interface) → Nothing to declare: write `typeof Ipv4BroadcastAddressFromString` after `const Ipv4BroadcastAddressFromString = v.literal("255.255.255.255")`; the value type is `v.InferOutput<typeof Ipv4BroadcastAddressFromString>`
- `Schema.Ipv4BroadcastAddressFromString` (const) → `v.literal("255.255.255.255")`
- `Schema.MacBroadcastAddress` (interface) → Nothing to declare: write `typeof MacBroadcastAddress` after `const MacBroadcastAddress = v.pipe(v.string(), v.mac48(), v.check((m) => m.toLowerCase()) === "ff:ff:ff:ff:ff:ff")`; the value type is `v.InferOutput<typeof MacBroadcastAddress>`
- `Schema.MacBroadcastAddress` (const) → `v.pipe(v.string(), v.mac48(), v.check((m) => m.toLowerCase()) === "ff:ff:ff:ff:ff:ff")`
- `Schema.MacBroadcastAddressFromString` (interface) → Nothing to declare: write `typeof MacBroadcastAddressFromString` after `const MacBroadcastAddressFromString = v.pipe(v.string(), v.mac48(), v.check((m) => m.toLowerCase()) === "ff:ff:ff:ff:ff:ff")`; the value type is `v.InferOutput<typeof MacBroadcastAddressFromString>`
- `Schema.MacBroadcastAddressFromString` (const) → `v.pipe(v.string(), v.mac48(), v.check((m) => m.toLowerCase()) === "ff:ff:ff:ff:ff:ff")`
- `Schema.IpLoopbackAddress` (interface) → Nothing to declare: write `typeof IpLoopbackAddress` after `const IpLoopbackAddress = v.pipe(v.union([v.ipv4(), v.ipv6()]), v.check((s) => ipaddr.parse(s).range() === "loopback"))`; the value type is `v.InferOutput<typeof IpLoopbackAddress>`
- `Schema.IpLoopbackAddress` (const) → `v.pipe(v.union([v.ipv4(), v.ipv6()]), v.check((s) => ipaddr.parse(s).range() === "loopback"))`
- `Schema.IpLoopbackAddressFromString` (interface) → Nothing to declare: write `typeof IpLoopbackAddressFromString` after `const IpLoopbackAddressFromString = v.pipe(v.union([v.ipv4(), v.ipv6()]), v.check((s) => ipaddr.parse(s).range() === "loopback"))`; the value type is `v.InferOutput<typeof IpLoopbackAddressFromString>`
- `Schema.IpLoopbackAddressFromString` (const) → `v.pipe(v.union([v.ipv4(), v.ipv6()]), v.check((s) => ipaddr.parse(s).range() === "loopback"))`
- `Schema.IpLinkLocalAddress` (interface) → Nothing to declare: write `typeof IpLinkLocalAddress` after `const IpLinkLocalAddress = v.pipe(v.union([v.ipv4(), v.ipv6()]), v.check((s) => ipaddr.parse(s).range() === "linkLocal"))`; the value type is `v.InferOutput<typeof IpLinkLocalAddress>`
- `Schema.IpLinkLocalAddress` (const) → `v.pipe(v.union([v.ipv4(), v.ipv6()]), v.check((s) => ipaddr.parse(s).range() === "linkLocal"))`
- `Schema.IpLinkLocalAddressFromString` (interface) → Nothing to declare: write `typeof IpLinkLocalAddressFromString` after `const IpLinkLocalAddressFromString = v.pipe(v.union([v.ipv4(), v.ipv6()]), v.check((s) => ipaddr.parse(s).range() === "linkLocal"))`; the value type is `v.InferOutput<typeof IpLinkLocalAddressFromString>`
- `Schema.IpLinkLocalAddressFromString` (const) → `v.pipe(v.union([v.ipv4(), v.ipv6()]), v.check((s) => ipaddr.parse(s).range() === "linkLocal"))`
- `Schema.IpUnspecifiedAddress` (interface) → Nothing to declare: write `typeof IpUnspecifiedAddress` after `const IpUnspecifiedAddress = v.picklist(["0.0.0.0", "::"])`; the value type is `v.InferOutput<typeof IpUnspecifiedAddress>`
- `Schema.IpUnspecifiedAddress` (const) → `v.picklist(["0.0.0.0", "::"])`
- `Schema.IpUnspecifiedAddressFromString` (interface) → Nothing to declare: write `typeof IpUnspecifiedAddressFromString` after `const IpUnspecifiedAddressFromString = v.picklist(["0.0.0.0", "::"])`; the value type is `v.InferOutput<typeof IpUnspecifiedAddressFromString>`
- `Schema.IpUnspecifiedAddressFromString` (const) → `v.picklist(["0.0.0.0", "::"])`
- `Schema.Ipv4PrivateAddress` (interface) → Nothing to declare: write `typeof Ipv4PrivateAddress` after `const Ipv4PrivateAddress = v.pipe(v.string(), v.ipv4(), v.check((s) => ipaddr.parse(s).range() === "private"))`; the value type is `v.InferOutput<typeof Ipv4PrivateAddress>`
- `Schema.Ipv4PrivateAddress` (const) → `v.pipe(v.string(), v.ipv4(), v.check((s) => ipaddr.parse(s).range() === "private"))`
- `Schema.Ipv4PrivateAddressFromString` (interface) → Nothing to declare: write `typeof Ipv4PrivateAddressFromString` after `const Ipv4PrivateAddressFromString = v.pipe(v.string(), v.ipv4(), v.check((s) => ipaddr.parse(s).range() === "private"))`; the value type is `v.InferOutput<typeof Ipv4PrivateAddressFromString>`
- `Schema.Ipv4PrivateAddressFromString` (const) → `v.pipe(v.string(), v.ipv4(), v.check((s) => ipaddr.parse(s).range() === "private"))`
- `Schema.Ipv6UniqueLocalAddress` (interface) → Nothing to declare: write `typeof Ipv6UniqueLocalAddress` after `const Ipv6UniqueLocalAddress = v.pipe(v.string(), v.ipv6(), v.check((s) => ipaddr.parse(s).range() === "uniqueLocal"))`; the value type is `v.InferOutput<typeof Ipv6UniqueLocalAddress>`
- `Schema.Ipv6UniqueLocalAddress` (const) → `v.pipe(v.string(), v.ipv6(), v.check((s) => ipaddr.parse(s).range() === "uniqueLocal"))`
- `Schema.Ipv6UniqueLocalAddressFromString` (interface) → Nothing to declare: write `typeof Ipv6UniqueLocalAddressFromString` after `const Ipv6UniqueLocalAddressFromString = v.pipe(v.string(), v.ipv6(), v.check((s) => ipaddr.parse(s).range() === "uniqueLocal"))`; the value type is `v.InferOutput<typeof Ipv6UniqueLocalAddressFromString>`
- `Schema.Ipv6UniqueLocalAddressFromString` (const) → `v.pipe(v.string(), v.ipv6(), v.check((s) => ipaddr.parse(s).range() === "uniqueLocal"))`
- `Schema.MacLocallyAdministeredAddress` (interface) → Nothing to declare: write `typeof MacLocallyAdministeredAddress` after `const MacLocallyAdministeredAddress = v.pipe(v.string(), v.mac48(), v.check((m) => (Number.parseInt(m.slice(0, 2), 16)) & 2) === 2)`; the value type is `v.InferOutput<typeof MacLocallyAdministeredAddress>`
- `Schema.MacLocallyAdministeredAddress` (const) → `v.pipe(v.string(), v.mac48(), v.check((m) => (Number.parseInt(m.slice(0, 2), 16)) & 2) === 2)`
- `Schema.MacLocallyAdministeredAddressFromString` (interface) → Nothing to declare: write `typeof MacLocallyAdministeredAddressFromString` after `const MacLocallyAdministeredAddressFromString = v.pipe(v.string(), v.mac48(), v.check((m) => (Number.parseInt(m.slice(0, 2), 16)) & 2) === 2)`; the value type is `v.InferOutput<typeof MacLocallyAdministeredAddressFromString>`
- `Schema.MacLocallyAdministeredAddressFromString` (const) → `v.pipe(v.string(), v.mac48(), v.check((m) => (Number.parseInt(m.slice(0, 2), 16)) & 2) === 2)`
- `Schema.MacUniversallyAdministeredAddress` (interface) → Nothing to declare: write `typeof MacUniversallyAdministeredAddress` after `const MacUniversallyAdministeredAddress = v.pipe(v.string(), v.mac48(), v.check((m) => (Number.parseInt(m.slice(0, 2), 16)) & 2) === 0)`; the value type is `v.InferOutput<typeof MacUniversallyAdministeredAddress>`
- `Schema.MacUniversallyAdministeredAddress` (const) → `v.pipe(v.string(), v.mac48(), v.check((m) => (Number.parseInt(m.slice(0, 2), 16)) & 2) === 0)`
- `Schema.MacUniversallyAdministeredAddressFromString` (interface) → Nothing to declare: write `typeof MacUniversallyAdministeredAddressFromString` after `const MacUniversallyAdministeredAddressFromString = v.pipe(v.string(), v.mac48(), v.check((m) => (Number.parseInt(m.slice(0, 2), 16)) & 2) === 0)`; the value type is `v.InferOutput<typeof MacUniversallyAdministeredAddressFromString>`
- `Schema.MacUniversallyAdministeredAddressFromString` (const) → `v.pipe(v.string(), v.mac48(), v.check((m) => (Number.parseInt(m.slice(0, 2), 16)) & 2) === 0)`
- `Schema.Ipv4Interface` (interface) → Nothing to declare: write `typeof Ipv4Interface` after `const Ipv4Interface = v.pipe(v.string(), v.regex(/^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\/(?:3[0-2]|[12]?\d)$/))`; the value type is `v.InferOutput<typeof Ipv4Interface>`
- `Schema.Ipv4Interface` (const) → `v.pipe(v.string(), v.regex(/^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\/(?:3[0-2]|[12]?\d)$/))`
- `Schema.Ipv4InterfaceFromString` (interface) → Nothing to declare: write `typeof Ipv4InterfaceFromString` after `const Ipv4InterfaceFromString = v.pipe(v.string(), v.regex(/^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\/(?:3[0-2]|[12]?\d)$/))`; the value type is `v.InferOutput<typeof Ipv4InterfaceFromString>`
- `Schema.Ipv4InterfaceFromString` (const) → `v.pipe(v.string(), v.regex(/^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\/(?:3[0-2]|[12]?\d)$/))`
- `Schema.Ipv6Interface` (interface) → Nothing to declare: write `typeof Ipv6Interface` after `const Ipv6Interface = v.pipe(v.string(), v.check((s) => { const [ip, bits = ''] = s.split('/'); return v.is(v.pipe(v.string(), v.ipv6()), ip) && /^(?:12[0-8]|1[01]\d|\d?\d)$/.test(bits); }))`; the value type is `v.InferOutput<typeof Ipv6Interface>`
- `Schema.Ipv6Interface` (const) → `v.pipe(v.string(), v.check((s) => { const [ip, bits = ''] = s.split('/'); return v.is(v.pipe(v.string(), v.ipv6()), ip) && /^(?:12[0-8]|1[01]\d|\d?\d)$/.test(bits); }))`
- `Schema.Ipv6InterfaceFromString` (interface) → Nothing to declare: write `typeof Ipv6InterfaceFromString` after `const Ipv6InterfaceFromString = v.pipe(v.string(), v.check((s) => { const [ip, bits = ''] = s.split('/'); return v.is(v.pipe(v.string(), v.ipv6()), ip) && /^(?:12[0-8]|1[01]\d|\d?\d)$/.test(bits); }))`; the value type is `v.InferOutput<typeof Ipv6InterfaceFromString>`
- `Schema.Ipv6InterfaceFromString` (const) → `v.pipe(v.string(), v.check((s) => { const [ip, bits = ''] = s.split('/'); return v.is(v.pipe(v.string(), v.ipv6()), ip) && /^(?:12[0-8]|1[01]\d|\d?\d)$/.test(bits); }))`
- `Schema.IpInterface` (interface) → Nothing to declare: write `typeof IpInterface` after `const IpInterface = v.union([v.pipe(v.string(), v.regex(/^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\/(?:3[0-2]|[12]?\d)$/)), v.pipe(v.string(), v.check((s) => { const [ip, bits = ''] = s.split('/'); return v.is(v.pipe(v.string(), v.ipv6()), ip) && /^(?:12[0-8]|1[01]\d|\d?\d)$/.test(bits); }))])`; the value type is `v.InferOutput<typeof IpInterface>`
- `Schema.IpInterface` (const) → `v.union([v.pipe(v.string(), v.regex(/^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\/(?:3[0-2]|[12]?\d)$/)), v.pipe(v.string(), v.check((s) => { const [ip, bits = ''] = s.split('/'); return v.is(v.pipe(v.string(), v.ipv6()), ip) && /^(?:12[0-8]|1[01]\d|\d?\d)$/.test(bits); }))])`
- `Schema.IpInterfaceFromString` (interface) → Nothing to declare: write `typeof IpInterfaceFromString` after `const IpInterfaceFromString = v.union([v.pipe(v.string(), v.regex(/^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\/(?:3[0-2]|[12]?\d)$/)), v.pipe(v.string(), v.check((s) => { const [ip, bits = ''] = s.split('/'); return v.is(v.pipe(v.string(), v.ipv6()), ip) && /^(?:12[0-8]|1[01]\d|\d?\d)$/.test(bits); }))])`; the value type is `v.InferOutput<typeof IpInterfaceFromString>`
- `Schema.IpInterfaceFromString` (const) → `v.union([v.pipe(v.string(), v.regex(/^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\/(?:3[0-2]|[12]?\d)$/)), v.pipe(v.string(), v.check((s) => { const [ip, bits = ''] = s.split('/'); return v.is(v.pipe(v.string(), v.ipv6()), ip) && /^(?:12[0-8]|1[01]\d|\d?\d)$/.test(bits); }))])`
- `Schema.Ipv4Network` (interface) → Nothing to declare: write `typeof Ipv4Network` after `const Ipv4Network = v.pipe(v.string(), v.regex(/^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\/(?:3[0-2]|[12]?\d)$/)).refine((c) => ipaddr.IPv4.networkAddressFromCIDR(c).toString() === c.split("/")[0], "host bits set")`; the value type is `v.InferOutput<typeof Ipv4Network>`
- `Schema.Ipv4Network` (const) → `v.pipe(v.string(), v.regex(/^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\/(?:3[0-2]|[12]?\d)$/)).refine((c) => ipaddr.IPv4.networkAddressFromCIDR(c).toString() === c.split("/")[0], "host bits set")`
- `Schema.Ipv4NetworkFromString` (interface) → Nothing to declare: write `typeof Ipv4NetworkFromString` after `const Ipv4NetworkFromString = v.pipe(v.string(), v.regex(/^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\/(?:3[0-2]|[12]?\d)$/)).refine((c) => ipaddr.IPv4.networkAddressFromCIDR(c).toString() === c.split("/")[0], "host bits set")`; the value type is `v.InferOutput<typeof Ipv4NetworkFromString>`
- `Schema.Ipv4NetworkFromString` (const) → `v.pipe(v.string(), v.regex(/^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\/(?:3[0-2]|[12]?\d)$/)).refine((c) => ipaddr.IPv4.networkAddressFromCIDR(c).toString() === c.split("/")[0], "host bits set")`
- `Schema.Ipv6Network` (interface) → Nothing to declare: write `typeof Ipv6Network` after `const Ipv6Network = v.pipe(v.string(), v.check((s) => { const [ip, bits = ''] = s.split('/'); return v.is(v.pipe(v.string(), v.ipv6()), ip) && /^(?:12[0-8]|1[01]\d|\d?\d)$/.test(bits); })).refine((c) => ipaddr.IPv6.networkAddressFromCIDR(c).toString() === ipaddr.parse(c.split("/")[0]).toString(), "host bits set")`; the value type is `v.InferOutput<typeof Ipv6Network>`
- `Schema.Ipv6Network` (const) → `v.pipe(v.string(), v.check((s) => { const [ip, bits = ''] = s.split('/'); return v.is(v.pipe(v.string(), v.ipv6()), ip) && /^(?:12[0-8]|1[01]\d|\d?\d)$/.test(bits); })).refine((c) => ipaddr.IPv6.networkAddressFromCIDR(c).toString() === ipaddr.parse(c.split("/")[0]).toString(), "host bits set")`
- `Schema.Ipv6NetworkFromString` (interface) → Nothing to declare: write `typeof Ipv6NetworkFromString` after `const Ipv6NetworkFromString = v.pipe(v.string(), v.check((s) => { const [ip, bits = ''] = s.split('/'); return v.is(v.pipe(v.string(), v.ipv6()), ip) && /^(?:12[0-8]|1[01]\d|\d?\d)$/.test(bits); })).refine((c) => ipaddr.IPv6.networkAddressFromCIDR(c).toString() === ipaddr.parse(c.split("/")[0]).toString(), "host bits set")`; the value type is `v.InferOutput<typeof Ipv6NetworkFromString>`
- `Schema.Ipv6NetworkFromString` (const) → `v.pipe(v.string(), v.check((s) => { const [ip, bits = ''] = s.split('/'); return v.is(v.pipe(v.string(), v.ipv6()), ip) && /^(?:12[0-8]|1[01]\d|\d?\d)$/.test(bits); })).refine((c) => ipaddr.IPv6.networkAddressFromCIDR(c).toString() === ipaddr.parse(c.split("/")[0]).toString(), "host bits set")`
- `Schema.IpNetwork` (interface) → Nothing to declare: write `typeof IpNetwork` after `const IpNetwork = v.pipe(v.union([v.pipe(v.string(), v.regex(/^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\/(?:3[0-2]|[12]?\d)$/)), v.pipe(v.string(), v.check((s) => { const [ip, bits = ''] = s.split('/'); return v.is(v.pipe(v.string(), v.ipv6()), ip) && /^(?:12[0-8]|1[01]\d|\d?\d)$/.test(bits); }))]), v.check((c) => { const [addr, len] = ipaddr.parseCIDR(c); return addr.toString() === (addr.kind() === "ipv4" ? ipaddr.IPv4 : ipaddr.IPv6).networkAddressFromCIDR(addr + "/" + len).toString(); }))`; the value type is `v.InferOutput<typeof IpNetwork>`
- `Schema.IpNetwork` (const) → `v.pipe(v.union([v.pipe(v.string(), v.regex(/^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\/(?:3[0-2]|[12]?\d)$/)), v.pipe(v.string(), v.check((s) => { const [ip, bits = ''] = s.split('/'); return v.is(v.pipe(v.string(), v.ipv6()), ip) && /^(?:12[0-8]|1[01]\d|\d?\d)$/.test(bits); }))]), v.check((c) => { const [addr, len] = ipaddr.parseCIDR(c); return addr.toString() === (addr.kind() === "ipv4" ? ipaddr.IPv4 : ipaddr.IPv6).networkAddressFromCIDR(addr + "/" + len).toString(); }))`
- `Schema.IpNetworkFromString` (interface) → Nothing to declare: write `typeof IpNetworkFromString` after `const IpNetworkFromString = v.pipe(v.union([v.pipe(v.string(), v.regex(/^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\/(?:3[0-2]|[12]?\d)$/)), v.pipe(v.string(), v.check((s) => { const [ip, bits = ''] = s.split('/'); return v.is(v.pipe(v.string(), v.ipv6()), ip) && /^(?:12[0-8]|1[01]\d|\d?\d)$/.test(bits); }))]), v.check((c) => { const [addr, len] = ipaddr.parseCIDR(c); return addr.toString() === (addr.kind() === "ipv4" ? ipaddr.IPv4 : ipaddr.IPv6).networkAddressFromCIDR(addr + "/" + len).toString(); }))`; the value type is `v.InferOutput<typeof IpNetworkFromString>`
- `Schema.IpNetworkFromString` (const) → `v.pipe(v.union([v.pipe(v.string(), v.regex(/^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\/(?:3[0-2]|[12]?\d)$/)), v.pipe(v.string(), v.check((s) => { const [ip, bits = ''] = s.split('/'); return v.is(v.pipe(v.string(), v.ipv6()), ip) && /^(?:12[0-8]|1[01]\d|\d?\d)$/.test(bits); }))]), v.check((c) => { const [addr, len] = ipaddr.parseCIDR(c); return addr.toString() === (addr.kind() === "ipv4" ? ipaddr.IPv4 : ipaddr.IPv6).networkAddressFromCIDR(addr + "/" + len).toString(); }))`
- `Schema.InetAddressV4` (interface) → Nothing to declare: write `typeof InetAddressV4` after `const InetAddressV4 = v.object({ address: v.ipv4(), port: v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(65_535)) })`; the value type is `v.InferOutput<typeof InetAddressV4>`
- `Schema.InetAddressV4` (const) → `v.object({ address: v.ipv4(), port: v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(65_535)) })`
- `Schema.InetAddressV6` (interface) → Nothing to declare: write `typeof InetAddressV6` after `const InetAddressV6 = v.object({ address: v.ipv6(), port: v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(65_535)) })`; the value type is `v.InferOutput<typeof InetAddressV6>`
- `Schema.InetAddressV6` (const) → `v.object({ address: v.ipv6(), port: v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(65_535)) })`
- `Schema.InetAddress` (interface) → Nothing to declare: write `typeof InetAddress` after `const InetAddress = v.object({ address: v.union([v.ipv4(), v.ipv6()]), port: v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(65_535)) })`; the value type is `v.InferOutput<typeof InetAddress>`
- `Schema.InetAddress` (const) → `v.object({ address: v.union([v.ipv4(), v.ipv6()]), port: v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(65_535)) })`
- `Schema.InetAddressFromString` (interface) → Nothing to declare: write `typeof InetAddressFromString` after `const InetAddressFromString = v.pipe(v.string(), v.transform((s) => { const u = new URL("tcp://" + s); return { host: u.hostname, port: Number(u.port) }; }))`; the value type is `v.InferOutput<typeof InetAddressFromString>`
- `Schema.InetAddressFromString` (const) → `v.pipe(v.string(), v.transform((s) => { const u = new URL("tcp://" + s); return { host: u.hostname, port: Number(u.port) }; }))`
- `Schema.UnixPathAddress` (interface) → Nothing to declare: write `typeof UnixPathAddress` after `const UnixPathAddress = v.pipe(v.string(), v.startsWith("/"))`; the value type is `v.InferOutput<typeof UnixPathAddress>`
- `Schema.UnixPathAddress` (const) → `v.pipe(v.string(), v.startsWith("/"))`
- `Schema.UnixPathAddressFromString` (interface) → Nothing to declare: write `typeof UnixPathAddressFromString` after `const UnixPathAddressFromString = v.pipe(v.string(), v.startsWith("/"))`; the value type is `v.InferOutput<typeof UnixPathAddressFromString>`
- `Schema.UnixPathAddressFromString` (const) → `v.pipe(v.string(), v.startsWith("/"))`
- `Schema.SocketAddress` (interface) → Nothing to declare: write `typeof SocketAddress` after `const SocketAddress = v.union([v.object({ address: v.string(), port: v.pipe(v.number(), v.integer()) }), v.object({ path: v.pipe(v.string(), v.startsWith("/")) })])`; the value type is `v.InferOutput<typeof SocketAddress>`
- `Schema.SocketAddress` (const) → `v.union([v.object({ address: v.string(), port: v.pipe(v.number(), v.integer()) }), v.object({ path: v.pipe(v.string(), v.startsWith("/")) })])`
- `Schema.DomainName` (interface) → Nothing to declare: write `typeof DomainName` after `const DomainName = v.pipe(v.string(), v.domain())`; the value type is `v.InferOutput<typeof DomainName>`
- `Schema.DomainName` (const) → `v.pipe(v.string(), v.domain())`
- `Schema.DomainNameFromString` (interface) → Nothing to declare: write `typeof DomainNameFromString` after `const DomainNameFromString = v.pipe(v.string(), v.domain())`; the value type is `v.InferOutput<typeof DomainNameFromString>`
- `Schema.DomainNameFromString` (const) → `v.pipe(v.string(), v.domain())`
- `Schema.ScopedIpv6Literal` (interface) → Nothing to declare: write `typeof ScopedIpv6Literal` after `const ScopedIpv6Literal = v.pipe(v.string(), v.regex(/^[0-9a-f:]+%[\w.-]+$/i))`; the value type is `v.InferOutput<typeof ScopedIpv6Literal>`
- `Schema.ScopedIpv6Literal` (const) → `v.pipe(v.string(), v.regex(/^[0-9a-f:]+%[\w.-]+$/i))`
- `Schema.ScopedIpv6LiteralFromString` (interface) → Nothing to declare: write `typeof ScopedIpv6LiteralFromString` after `const ScopedIpv6LiteralFromString = v.pipe(v.string(), v.regex(/^[0-9a-f:]+%[\w.-]+$/i))`; the value type is `v.InferOutput<typeof ScopedIpv6LiteralFromString>`
- `Schema.ScopedIpv6LiteralFromString` (const) → `v.pipe(v.string(), v.regex(/^[0-9a-f:]+%[\w.-]+$/i))`
- `Schema.Host` (interface) → Nothing to declare: write `typeof Host` after `const Host = v.union([v.pipe(v.string(), v.domain()), v.ipv4(), v.ipv6()])`; the value type is `v.InferOutput<typeof Host>`
- `Schema.Host` (const) → `v.union([v.pipe(v.string(), v.domain()), v.ipv4(), v.ipv6()])`
- `Schema.HostFromString` (interface) → Nothing to declare: write `typeof HostFromString` after `const HostFromString = v.union([v.pipe(v.string(), v.domain()), v.ipv4(), v.ipv6()])`; the value type is `v.InferOutput<typeof HostFromString>`
- `Schema.HostFromString` (const) → `v.union([v.pipe(v.string(), v.domain()), v.ipv4(), v.ipv6()])`
- `Schema.HostPort` (interface) → Nothing to declare: write `typeof HostPort` after `const HostPort = v.object({ host: v.union([v.pipe(v.string(), v.domain()), v.ipv4(), v.ipv6()]), port: v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(65_535)) })`; the value type is `v.InferOutput<typeof HostPort>`
- `Schema.HostPort` (const) → `v.object({ host: v.union([v.pipe(v.string(), v.domain()), v.ipv4(), v.ipv6()]), port: v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(65_535)) })`
- `Schema.HostPortFromString` (interface) → Nothing to declare: write `typeof HostPortFromString` after `const HostPortFromString = v.pipe(v.string(), v.transform((s) => { const u = new URL("tcp://" + s); return { host: u.hostname, port: Number(u.port) }; }))`; the value type is `v.InferOutput<typeof HostPortFromString>`
- `Schema.HostPortFromString` (const) → `v.pipe(v.string(), v.transform((s) => { const u = new URL("tcp://" + s); return { host: u.hostname, port: Number(u.port) }; }))`
- `Schema.DnsRecordType` (interface) → Nothing to declare: write `typeof DnsRecordType` after `const DnsRecordType = v.picklist(["A", "AAAA", "CAA", "CNAME", "MX", "NAPTR", "NS", "PTR", "SOA", "SRV", "TLSA", "TXT"])`; the value type is `v.InferOutput<typeof DnsRecordType>`
- `Schema.DnsRecordType` (const) → `v.picklist(["A", "AAAA", "CAA", "CNAME", "MX", "NAPTR", "NS", "PTR", "SOA", "SRV", "TLSA", "TXT"])`
- `Schema.DnsARecord` (interface) → Nothing to declare: write `typeof DnsARecord` after `const DnsARecord = v.object({ type: v.literal("A"), address: v.ipv4(), ttl: v.number() })`; the value type is `v.InferOutput<typeof DnsARecord>`
- `Schema.DnsARecord` (const) → `v.object({ type: v.literal("A"), address: v.ipv4(), ttl: v.number() })`
- `Schema.DnsAaaaRecord` (interface) → Nothing to declare: write `typeof DnsAaaaRecord` after `const DnsAaaaRecord = v.object({ type: v.literal("AAAA"), address: v.ipv6(), ttl: v.number() })`; the value type is `v.InferOutput<typeof DnsAaaaRecord>`
- `Schema.DnsAaaaRecord` (const) → `v.object({ type: v.literal("AAAA"), address: v.ipv6(), ttl: v.number() })`
- `Schema.DnsCaaRecord` (interface) → Nothing to declare: write `typeof DnsCaaRecord` after `const DnsCaaRecord = v.object({ type: v.literal("CAA"), critical: v.number(), issue: v.optional(v.string()), issuewild: v.optional(v.string()) })`; the value type is `v.InferOutput<typeof DnsCaaRecord>`
- `Schema.DnsCaaRecord` (const) → `v.object({ type: v.literal("CAA"), critical: v.number(), issue: v.optional(v.string()), issuewild: v.optional(v.string()) })`
- `Schema.DnsCnameRecord` (interface) → Nothing to declare: write `typeof DnsCnameRecord` after `const DnsCnameRecord = v.object({ type: v.literal("CNAME"), value: v.pipe(v.string(), v.domain()) })`; the value type is `v.InferOutput<typeof DnsCnameRecord>`
- `Schema.DnsCnameRecord` (const) → `v.object({ type: v.literal("CNAME"), value: v.pipe(v.string(), v.domain()) })`
- `Schema.DnsMxRecord` (interface) → Nothing to declare: write `typeof DnsMxRecord` after `const DnsMxRecord = v.object({ type: v.literal("MX"), exchange: v.pipe(v.string(), v.domain()), priority: v.pipe(v.number(), v.integer()) })`; the value type is `v.InferOutput<typeof DnsMxRecord>`
- `Schema.DnsMxRecord` (const) → `v.object({ type: v.literal("MX"), exchange: v.pipe(v.string(), v.domain()), priority: v.pipe(v.number(), v.integer()) })`
- `Schema.DnsNaptrRecord` (interface) → Nothing to declare: write `typeof DnsNaptrRecord` after `const DnsNaptrRecord = v.object({ type: v.literal("NAPTR"), flags: v.string(), service: v.string(), regexp: v.string(), replacement: v.string(), order: v.number(), preference: v.number() })`; the value type is `v.InferOutput<typeof DnsNaptrRecord>`
- `Schema.DnsNaptrRecord` (const) → `v.object({ type: v.literal("NAPTR"), flags: v.string(), service: v.string(), regexp: v.string(), replacement: v.string(), order: v.number(), preference: v.number() })`
- `Schema.DnsNsRecord` (interface) → Nothing to declare: write `typeof DnsNsRecord` after `const DnsNsRecord = v.object({ type: v.literal("NS"), value: v.pipe(v.string(), v.domain()) })`; the value type is `v.InferOutput<typeof DnsNsRecord>`
- `Schema.DnsNsRecord` (const) → `v.object({ type: v.literal("NS"), value: v.pipe(v.string(), v.domain()) })`
- `Schema.DnsPtrRecord` (interface) → Nothing to declare: write `typeof DnsPtrRecord` after `const DnsPtrRecord = v.object({ type: v.literal("PTR"), value: v.pipe(v.string(), v.domain()) })`; the value type is `v.InferOutput<typeof DnsPtrRecord>`
- `Schema.DnsPtrRecord` (const) → `v.object({ type: v.literal("PTR"), value: v.pipe(v.string(), v.domain()) })`
- `Schema.DnsSoaRecord` (interface) → Nothing to declare: write `typeof DnsSoaRecord` after `const DnsSoaRecord = v.object({ type: v.literal("SOA"), nsname: v.string(), hostmaster: v.string(), serial: v.number(), refresh: v.number(), retry: v.number(), expire: v.number(), minttl: v.number() })`; the value type is `v.InferOutput<typeof DnsSoaRecord>`
- `Schema.DnsSoaRecord` (const) → `v.object({ type: v.literal("SOA"), nsname: v.string(), hostmaster: v.string(), serial: v.number(), refresh: v.number(), retry: v.number(), expire: v.number(), minttl: v.number() })`
- `Schema.DnsSrvRecord` (interface) → Nothing to declare: write `typeof DnsSrvRecord` after `const DnsSrvRecord = v.object({ type: v.literal("SRV"), name: v.pipe(v.string(), v.domain()), port: v.pipe(v.number(), v.integer()), priority: v.number(), weight: v.number() })`; the value type is `v.InferOutput<typeof DnsSrvRecord>`
- `Schema.DnsSrvRecord` (const) → `v.object({ type: v.literal("SRV"), name: v.pipe(v.string(), v.domain()), port: v.pipe(v.number(), v.integer()), priority: v.number(), weight: v.number() })`
- `Schema.DnsTlsaRecord` (interface) → Nothing to declare: write `typeof DnsTlsaRecord` after `const DnsTlsaRecord = v.object({ type: v.literal("TLSA"), certUsage: v.number(), selector: v.number(), match: v.number(), data: v.instance(ArrayBuffer) })`; the value type is `v.InferOutput<typeof DnsTlsaRecord>`
- `Schema.DnsTlsaRecord` (const) → `v.object({ type: v.literal("TLSA"), certUsage: v.number(), selector: v.number(), match: v.number(), data: v.instance(ArrayBuffer) })`
- `Schema.DnsTxtRecord` (interface) → Nothing to declare: write `typeof DnsTxtRecord` after `const DnsTxtRecord = v.object({ type: v.literal("TXT"), entries: v.array(v.string()) })`; the value type is `v.InferOutput<typeof DnsTxtRecord>`
- `Schema.DnsTxtRecord` (const) → `v.object({ type: v.literal("TXT"), entries: v.array(v.string()) })`
- `Schema.DnsRecord` (interface) → Nothing to declare: write `typeof DnsRecord` after `const DnsRecord = v.variant("type", [DnsARecord, DnsAaaaRecord, DnsMxRecord, DnsTxtRecord /* … */])`; the value type is `v.InferOutput<typeof DnsRecord>`
- `Schema.DnsRecord` (const) → `v.variant("type", [DnsARecord, DnsAaaaRecord, DnsMxRecord, DnsTxtRecord /* … */])`
- `Schema.MacKey` (interface) → Nothing to declare: write `typeof MacKey` after `const MacKey = v.custom<CryptoKey>((k) => k instanceof CryptoKey && k.algorithm.name === "HMAC")`; the value type is `v.InferOutput<typeof MacKey>`
- `Schema.MacKey` (const) → `v.custom<CryptoKey>((k) => k instanceof CryptoKey && k.algorithm.name === "HMAC")`
- `Schema.MacKeyFromBytes` → `const key = await crypto.subtle.importKey("raw", bytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"])`
- `Schema.MacKeyFromFormat` → `const key = await crypto.subtle.importKey("jwk", material, { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"])`
- `Schema.AeadKey` (interface) → Nothing to declare: write `typeof AeadKey` after `const AeadKey = v.custom<CryptoKey>((k) => k instanceof CryptoKey && k.algorithm.name === "AES-GCM")`; the value type is `v.InferOutput<typeof AeadKey>`
- `Schema.AeadKey` (const) → `v.custom<CryptoKey>((k) => k instanceof CryptoKey && k.algorithm.name === "AES-GCM")`
- `Schema.AeadKeyFromBytes` → `const key = await crypto.subtle.importKey("raw", bytes, "AES-GCM", false, ["encrypt", "decrypt"])`
- `Schema.AeadKeyFromFormat` → `const key = await crypto.subtle.importKey("jwk", material, "AES-GCM", false, ["encrypt", "decrypt"])`
- `Schema.CipherKey` (interface) → Nothing to declare: write `typeof CipherKey` after `const CipherKey = v.custom<CryptoKey>((k) => k instanceof CryptoKey && k.algorithm.name === "AES-CBC")`; the value type is `v.InferOutput<typeof CipherKey>`
- `Schema.CipherKey` (const) → `v.custom<CryptoKey>((k) => k instanceof CryptoKey && k.algorithm.name === "AES-CBC")`
- `Schema.CipherKeyFromBytes` → `const key = await crypto.subtle.importKey("raw", bytes, "AES-CBC", false, ["encrypt", "decrypt"])`
- `Schema.CipherKeyFromFormat` → `const key = await crypto.subtle.importKey("jwk", material, "AES-CBC", false, ["encrypt", "decrypt"])`
- `Schema.SignaturePublicKey` (interface) → Nothing to declare: write `typeof SignaturePublicKey` after `const SignaturePublicKey = v.custom<CryptoKey>((k) => k instanceof CryptoKey && k.algorithm.name === "Ed25519")`; the value type is `v.InferOutput<typeof SignaturePublicKey>`
- `Schema.SignaturePublicKey` (const) → `v.custom<CryptoKey>((k) => k instanceof CryptoKey && k.algorithm.name === "Ed25519")`
- `Schema.SignaturePublicKeyFromBytes` → `const key = await crypto.subtle.importKey("raw", bytes, "Ed25519", true, ["verify"])`
- `Schema.SignaturePublicKeyFromFormat` → `const key = await crypto.subtle.importKey("spki", material, "Ed25519", true, ["verify"])`
- `Schema.SignaturePrivateKey` (interface) → Nothing to declare: write `typeof SignaturePrivateKey` after `const SignaturePrivateKey = v.custom<CryptoKey>((k) => k instanceof CryptoKey && k.algorithm.name === "Ed25519")`; the value type is `v.InferOutput<typeof SignaturePrivateKey>`
- `Schema.SignaturePrivateKey` (const) → `v.custom<CryptoKey>((k) => k instanceof CryptoKey && k.algorithm.name === "Ed25519")`
- `Schema.SignaturePrivateKeyFromBytes` → `const key = await crypto.subtle.importKey("pkcs8", bytes, "Ed25519", false, ["sign"])`
- `Schema.SignaturePrivateKeyFromFormat` → `const key = await crypto.subtle.importKey("pkcs8", material, "Ed25519", false, ["sign"])`
- `Schema.KeyAgreementPublicKey` (interface) → Nothing to declare: write `typeof KeyAgreementPublicKey` after `const KeyAgreementPublicKey = v.custom<CryptoKey>((k) => k instanceof CryptoKey && k.algorithm.name === "X25519")`; the value type is `v.InferOutput<typeof KeyAgreementPublicKey>`
- `Schema.KeyAgreementPublicKey` (const) → `v.custom<CryptoKey>((k) => k instanceof CryptoKey && k.algorithm.name === "X25519")`
- `Schema.KeyAgreementPublicKeyFromBytes` → `const key = await crypto.subtle.importKey("raw", bytes, "X25519", true, [])`
- `Schema.KeyAgreementPublicKeyFromFormat` → `const key = await crypto.subtle.importKey("spki", material, "X25519", true, [])`
- `Schema.KeyAgreementPrivateKey` (interface) → Nothing to declare: write `typeof KeyAgreementPrivateKey` after `const KeyAgreementPrivateKey = v.custom<CryptoKey>((k) => k instanceof CryptoKey && k.algorithm.name === "X25519")`; the value type is `v.InferOutput<typeof KeyAgreementPrivateKey>`
- `Schema.KeyAgreementPrivateKey` (const) → `v.custom<CryptoKey>((k) => k instanceof CryptoKey && k.algorithm.name === "X25519")`
- `Schema.KeyAgreementPrivateKeyFromBytes` → `const key = await crypto.subtle.importKey("pkcs8", bytes, "X25519", false, ["deriveBits"])`
- `Schema.KeyAgreementPrivateKeyFromFormat` → `const key = await crypto.subtle.importKey("pkcs8", material, "X25519", false, ["deriveBits"])`
- `Schema.KeyWrapKey` (interface) → Nothing to declare: write `typeof KeyWrapKey` after `const KeyWrapKey = v.custom<CryptoKey>((k) => k instanceof CryptoKey && k.algorithm.name === "AES-KW")`; the value type is `v.InferOutput<typeof KeyWrapKey>`
- `Schema.KeyWrapKey` (const) → `v.custom<CryptoKey>((k) => k instanceof CryptoKey && k.algorithm.name === "AES-KW")`
- `Schema.KeyWrapKeyFromBytes` → `const key = await crypto.subtle.importKey("raw", bytes, "AES-KW", false, ["wrapKey", "unwrapKey"])`
- `Schema.KeyWrapKeyFromFormat` → `const key = await crypto.subtle.importKey("jwk", material, "AES-KW", false, ["wrapKey", "unwrapKey"])`
- `Schema.KeyWrapPublicKey` (interface) → Nothing to declare: write `typeof KeyWrapPublicKey` after `const KeyWrapPublicKey = v.custom<CryptoKey>((k) => k instanceof CryptoKey && k.algorithm.name === "RSA-OAEP")`; the value type is `v.InferOutput<typeof KeyWrapPublicKey>`
- `Schema.KeyWrapPublicKey` (const) → `v.custom<CryptoKey>((k) => k instanceof CryptoKey && k.algorithm.name === "RSA-OAEP")`
- `Schema.KeyWrapPublicKeyFromFormat` → `const key = await crypto.subtle.importKey("spki", material, { name: "RSA-OAEP", hash: "SHA-256" }, true, ["wrapKey"])`
- `Schema.KeyWrapPrivateKey` (interface) → Nothing to declare: write `typeof KeyWrapPrivateKey` after `const KeyWrapPrivateKey = v.custom<CryptoKey>((k) => k instanceof CryptoKey && k.algorithm.name === "RSA-OAEP")`; the value type is `v.InferOutput<typeof KeyWrapPrivateKey>`
- `Schema.KeyWrapPrivateKey` (const) → `v.custom<CryptoKey>((k) => k instanceof CryptoKey && k.algorithm.name === "RSA-OAEP")`
- `Schema.KeyWrapPrivateKeyFromFormat` → `const key = await crypto.subtle.importKey("pkcs8", material, { name: "RSA-OAEP", hash: "SHA-256" }, false, ["unwrapKey"])`
- `Schema.EncodedGraph` → `type GraphWire = { nodes: NodeData[]; edges: [number, number][] }`
- `Schema.GraphIso` → `{ nodes: NodeData[]; edges: [number, number][] }`
- `Schema.Graph` (interface) → Nothing to declare: write `typeof Graph` after `const Graph = v.object({ nodes: v.array(NodeData), edges: v.array(v.tuple([v.number(), v.number()])) })`; the value type is `v.InferOutput<typeof Graph>`
- `Schema.Graph` (function) → `v.object({ nodes: v.array(NodeData), edges: v.array(v.tuple([v.number(), v.number()])) })`
- `Schema.Cookie` (interface) → Nothing to declare: write `typeof Cookie` after `const Cookie = v.object({ name: v.string(), value: v.string(), options: v.partial(v.object({ path: v.string(), maxAge: v.number(), httpOnly: v.boolean(), secure: v.boolean() })) })`; the value type is `v.InferOutput<typeof Cookie>`
- `Schema.Cookie` (const) → `v.object({ name: v.string(), value: v.string(), options: v.partial(v.object({ path: v.string(), maxAge: v.number(), httpOnly: v.boolean(), secure: v.boolean() })) })`
- `Schema.Cookies` (interface) → Nothing to declare: write `typeof Cookies` after `const Cookies = decode(v.object({ session: v.string() }))(cookie.parse(request.headers.get("cookie") ?? ""))`; the value type is `v.InferOutput<typeof Cookies>`
- `Schema.Cookies` (const) → `decode(v.object({ session: v.string() }))(cookie.parse(request.headers.get("cookie") ?? ""))`
- `Schema.RecordFromCookies` (interface) → Nothing to declare: write `typeof RecordFromCookies` after `const RecordFromCookies = decode(v.object({ session: v.string() }))(cookie.parse(request.headers.get("cookie") ?? ""))`; the value type is `v.InferOutput<typeof RecordFromCookies>`
- `Schema.RecordFromCookies` (const) → `decode(v.object({ session: v.string() }))(cookie.parse(request.headers.get("cookie") ?? ""))`
- `Schema.Headers` (interface) → Nothing to declare: write `typeof Headers` after `const Headers = v.instance(Headers)`; the value type is `v.InferOutput<typeof Headers>`
- `Schema.Headers` (const) → `v.instance(Headers)`
- `Schema.RetryAfter` (interface) → Nothing to declare: write `typeof RetryAfter` after `const RetryAfter = v.pipe(v.string(), v.transform((s) => (/^\d+$/.test(s) ? Number(s) * 1000 : Math.max(0, Date.parse(s) - Date.now()))))`; the value type is `v.InferOutput<typeof RetryAfter>`
- `Schema.RetryAfter` (const) → `v.pipe(v.string(), v.transform((s) => (/^\d+$/.test(s) ? Number(s) * 1000 : Math.max(0, Date.parse(s) - Date.now()))))`
- `Schema.RetryAfterFromString` (interface) → Nothing to declare: write `typeof RetryAfterFromString` after `const RetryAfterFromString = v.pipe(v.string(), v.transform((s) => (/^\d+$/.test(s) ? Number(s) * 1000 : Math.max(0, Date.parse(s) - Date.now()))))`; the value type is `v.InferOutput<typeof RetryAfterFromString>`
- `Schema.RetryAfterFromString` (const) → `v.pipe(v.string(), v.transform((s) => (/^\d+$/.test(s) ? Number(s) * 1000 : Math.max(0, Date.parse(s) - Date.now()))))`
- `Schema.LinkHeaderFromString` (interface) → Nothing to declare: write `typeof LinkHeaderFromString` after `const LinkHeaderFromString = v.pipe(v.string(), v.transform((s) => Object.fromEntries([...s.matchAll(/<([^>]+)>;\s*rel="([^"]+)"/g)].map((m) => [m[2], m[1]]))))`; the value type is `v.InferOutput<typeof LinkHeaderFromString>`
- `Schema.LinkHeaderFromString` (const) → `v.pipe(v.string(), v.transform((s) => Object.fromEntries([...s.matchAll(/<([^>]+)>;\s*rel="([^"]+)"/g)].map((m) => [m[2], m[1]]))))`
- `Schema.UrlParams` (interface) → Nothing to declare: write `typeof UrlParams` after `const UrlParams = v.instance(URLSearchParams)`; the value type is `v.InferOutput<typeof UrlParams>`
- `Schema.UrlParams` (const) → `v.instance(URLSearchParams)`
- `Schema.JsonFromUrlParamsField` (interface) → Nothing to declare: write `typeof JsonFromUrlParamsField` after `const JsonFromUrlParamsField = v.pipe(v.string(), v.transform((s) => JSON.parse(s)), Filter)`; the value type is `v.InferOutput<typeof JsonFromUrlParamsField>`
- `Schema.JsonFromUrlParamsField` (const) → `v.pipe(v.string(), v.transform((s) => JSON.parse(s)), Filter)`
- `Schema.RecordFromUrlParams` (interface) → Nothing to declare: write `typeof RecordFromUrlParams` after `const RecordFromUrlParams = decode(Query)(Object.fromEntries(url.searchParams))`; the value type is `v.InferOutput<typeof RecordFromUrlParams>`
- `Schema.RecordFromUrlParams` (const) → `decode(Query)(Object.fromEntries(url.searchParams))`
- `Schema.SemVer` (interface) → Nothing to declare: write `typeof SemVer` after `const SemVer = v.pipe(v.string(), v.check((s) => semver.valid(s) !== null, "not a semantic version"))`; the value type is `v.InferOutput<typeof SemVer>`
- `Schema.SemVer` (const) → `v.pipe(v.string(), v.check((s) => semver.valid(s) !== null, "not a semantic version"))`
- `Schema.SemVerFromString` (interface) → Nothing to declare: write `typeof SemVerFromString` after `const SemVerFromString = v.pipe(v.string(), v.check((s) => semver.valid(s) !== null, "not a semantic version"))`; the value type is `v.InferOutput<typeof SemVerFromString>`
- `Schema.SemVerFromString` (const) → `v.pipe(v.string(), v.check((s) => semver.valid(s) !== null, "not a semantic version"))`
- `Schema.SemVerRange` (interface) → Nothing to declare: write `typeof SemVerRange` after `const SemVerRange = v.pipe(v.string(), v.check((s) => semver.validRange(s) !== null, "not a version range"))`; the value type is `v.InferOutput<typeof SemVerRange>`
- `Schema.SemVerRange` (const) → `v.pipe(v.string(), v.check((s) => semver.validRange(s) !== null, "not a version range"))`
- `Schema.SemVerRangeFromString` (interface) → Nothing to declare: write `typeof SemVerRangeFromString` after `const SemVerRangeFromString = v.pipe(v.string(), v.check((s) => semver.validRange(s) !== null, "not a version range"))`; the value type is `v.InferOutput<typeof SemVerRangeFromString>`
- `Schema.SemVerRangeFromString` (const) → `v.pipe(v.string(), v.check((s) => semver.validRange(s) !== null, "not a version range"))`
- `Schema.toEncoderXml` → `new XMLBuilder({ format: true }).build(toWire(user))`
- `Schema.toDifferJsonPatch` → `const patch = jsonpatch.compare(before, after)`

## Use these instead

A validation library, a codec framework, a network-address catalogue and a class system, sharing one import. Pick a validator; they all speak Standard Schema now.

- [zod](https://www.npmjs.com/package/zod): schema validator with transforms, codecs, JSON Schema output and metadata. Fits because: implements Standard Schema v1, so `decode(schema)` accepts it as is; plain objects out, MIT. The `v.` snippets in this file follow its API shape.
- [valibot](https://www.npmjs.com/package/valibot): modular validator with very small bundles. Fits because: Standard Schema v1, tree-shakeable per function (QG-08 on edge workers), MIT.
- [arktype](https://www.npmjs.com/package/arktype): validator with TypeScript-syntax definitions and fast runtime checks. Fits because: Standard Schema v1, no build step, MIT.

## Notes and gaps

- G1 parity row "Schema → Standard Schema v1 recipe (any compliant validator); `decode(schema)` returns `Op<A, ParseError>`". better-effect ships no schema language. `@better-effect/schema` is the bridge: `decode(schema)` gives `(input: unknown) => Op<A, ParseError>`, where `ParseError` is a `Tagged` error carrying the Standard Schema issues.
- Snippets use `v` as a stand-in for the project's validator, written in a Zod-like dialect because a concrete replacement needs a concrete syntax. Valibot and ArkType have the same features under other names; nothing in `@better-effect/schema` depends on which one is used.
- Reading the table: constructor and schema rows show the line you write. Each upstream schema also exports an interface of the same name; those rows say "nothing to declare", because the type is inferred (`typeof X`, `v.InferOutput<typeof X>`) and every schema is a `StandardSchemaV1<In, Out>`.
- The typed-input and unknown-input variants (`decodeEffect` vs `decodeUnknownEffect` and friends) collapse: boundaries receive `unknown`, and there is one `decode`.
- Q-C08-11 (open, existing): the encode direction. Standard Schema v1 validates one way. Every `encode*` row is recorded as `open` under that question, with what works today: a plain mapper function (`toWire(user)`) or the validator's own codec. The same decision covers `flip`, `encodeTo` and the encoder types.
- Q-C11-08 (open): JSON Schema. The Standard JSON Schema interface (`~standard.jsonSchema.input/output`) is now part of the spec family. Should `@better-effect/schema` export a thin `jsonSchema(schema, { target })` over it so recipes (OpenAPI, tool definitions) have one call, or do recipes read the interface themselves?
- Q-C11-09 (open): schema-backed errors. Upstream `Schema.TaggedError` gives an error class that also knows its wire format, which RPC and workflow recipes rely on to send failures across processes. `Tagged("X")<{…}>` has no schema. Options: (a) keep them separate (class plus a wire schema, shown in the row); (b) `@better-effect/schema` `taggedSchema("NotFound", fields)` returning both the class and its schema; (c) leave it to each recipe. Decide before the RPC recipe work.
- Scope leak worth seeing: about 250 exports are network addresses, DNS records, crypto key formats, cookies and HTTP headers. They are marked `out-of-scope` with the platform or library line that does the job (`URL`, `Headers`, `crypto.subtle.importKey`, an IP library). This is RC-3 ("standard library for everything") in one file.
- Upstream data types (Option, Chunk, HashMap, Cause, Exit, Redacted, Duration, DateTime, BigDecimal) follow their own modules: absent values are `undefined`, collections are platform collections, failures are `Tagged` values, secrets use the `redacted` proposal, time is milliseconds or (in application code) Temporal.
- Class-based models (`Schema.Class`, `TaggedClass`) become an object schema plus an inferred type. Behaviour lives in functions beside the data, not in methods on a validated class (C-07).
- Sketch (example only): `const User = v.object({ id: v.uuid(), email: v.email(), role: v.optional(v.picklist(["admin", "member"]), "member") }); const createUser = (body: unknown) => op<{ errors: ParseError | DbError; deps: { db: Db } }>('createUser')(async ({ use, deps, signal }) => { const user = await use(decode(User)(body)); return deps.db.insert(user, { signal }); });`

---
<!-- file: api/packages/effect/SchemaAST.md -->

# packages/effect/SchemaAST → better-effect

Upstream purpose: The abstract syntax tree behind upstream schemas: node classes for every type shape, guards, builders, the encoding chain and checks attached to nodes, the parser that walks the tree, union-discrimination helpers, annotation resolution and JSON/string-tree conversions.

Module disposition: not-needed → no own AST: the portable description of a schema is JSON Schema (`toJsonSchema(schema)` or the Standard JSON Schema interface); deeper introspection is the validator's own API

Package fate: see package summary

## Exports (172)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `AST` | type | `not-needed` | The portable tree is JSON Schema: `const node = toJsonSchema(User)` (type `JSONSchema7` / the emitter's own type) | No own AST; introspect JSON Schema or the validator's `schema.def` |
| `isAST` | function | `not-needed` | `typeof node === "object" && node !== null` on a JSON Schema node; for schemas: `"~standard" in x` |  |
| `isDeclaration` | const | `standard` | Not expressible in JSON Schema; validator: `schema.def.type === "custom"` | Introspection is validator-specific; JSON Schema is the portable view |
| `isNull` | const | `standard` | JSON Schema: `node.type === "null"`; validator: `schema.def.type === "null"` | Introspection is validator-specific; JSON Schema is the portable view |
| `isUndefined` | const | `standard` | Not expressible in JSON Schema; validator: `schema.def.type === "undefined"` | Introspection is validator-specific; JSON Schema is the portable view |
| `isVoid` | const | `standard` | Not expressible in JSON Schema; validator: `schema.def.type === "void"` | Introspection is validator-specific; JSON Schema is the portable view |
| `isNever` | const | `standard` | JSON Schema: `"not" in node && Object.keys(node.not).length === 0`; validator: `schema.def.type === "never"` | Introspection is validator-specific; JSON Schema is the portable view |
| `isUnknown` | const | `standard` | JSON Schema: `Object.keys(node).length === 0`; validator: `schema.def.type === "unknown"` | Introspection is validator-specific; JSON Schema is the portable view |
| `isAny` | const | `standard` | JSON Schema: `Object.keys(node).length === 0`; validator: `schema.def.type === "any"` | Introspection is validator-specific; JSON Schema is the portable view |
| `isString` | const | `standard` | JSON Schema: `node.type === "string"`; validator: `schema.def.type === "string"` | Introspection is validator-specific; JSON Schema is the portable view |
| `isNumber` | const | `standard` | JSON Schema: `node.type === "number" \|\| node.type === "integer"`; validator: `schema.def.type === "number"` | Introspection is validator-specific; JSON Schema is the portable view |
| `isBoolean` | const | `standard` | JSON Schema: `node.type === "boolean"`; validator: `schema.def.type === "boolean"` | Introspection is validator-specific; JSON Schema is the portable view |
| `isBigInt` | const | `standard` | Not expressible in JSON Schema; validator: `schema.def.type === "bigint"` | Introspection is validator-specific; JSON Schema is the portable view |
| `isSymbol` | const | `standard` | Not expressible in JSON Schema; validator: `schema.def.type === "symbol"` | Introspection is validator-specific; JSON Schema is the portable view |
| `isLiteral` | const | `standard` | JSON Schema: `"const" in node`; validator: `schema.def.type === "literal"` | Introspection is validator-specific; JSON Schema is the portable view |
| `isUniqueSymbol` | const | `standard` | Not expressible in JSON Schema; validator: `schema.def.type === "custom"` | Introspection is validator-specific; JSON Schema is the portable view |
| `isObjectKeyword` | const | `standard` | Not expressible in JSON Schema; validator: `schema.def.type === "custom"` | Introspection is validator-specific; JSON Schema is the portable view |
| `isEnum` | const | `standard` | JSON Schema: `Array.isArray(node.enum)`; validator: `schema.def.type === "enum"` | Introspection is validator-specific; JSON Schema is the portable view |
| `isTemplateLiteral` | const | `standard` | JSON Schema: `node.type === "string" && "pattern" in node`; validator: `schema.def.type === "template_literal"` | Introspection is validator-specific; JSON Schema is the portable view |
| `isArrays` | const | `standard` | JSON Schema: `node.type === "array"`; validator: `schema.def.type === "array"` | Introspection is validator-specific; JSON Schema is the portable view |
| `isObjects` | const | `standard` | JSON Schema: `node.type === "object"`; validator: `schema.def.type === "object"` | Introspection is validator-specific; JSON Schema is the portable view |
| `isUnion` | const | `standard` | JSON Schema: `Array.isArray(node.anyOf) \|\| Array.isArray(node.oneOf)`; validator: `schema.def.type === "union"` | Introspection is validator-specific; JSON Schema is the portable view |
| `isSuspend` | const | `standard` | JSON Schema: `typeof node.$ref === "string"`; validator: `schema.def.type === "lazy"` | Introspection is validator-specific; JSON Schema is the portable view |
| `Link` | interface | `not-needed` | Nothing to write; a transform step is the function you pass to `v.transform(fn)` | Encoding-chain link, internal |
| `Link` | const | `not-needed` | `v.pipe(v.string(), v.transform((s) => Number(s)))` | No link objects to build |
| `Encoding` | type | `not-needed` | Nothing to write; a chain of transforms is `v.pipe(S, a, b)` in the validator |  |
| `ParseOptions` | interface | `standard` | Validator parse options: `User.parse(input, { reportInput: false })`; for unknown keys pick `v.strictObject` / `v.looseObject` in the schema | Options belong to the validator |
| `defaultParseOptions` | const | `standard` | `v.parse(User, input)` (the validator's defaults) |  |
| `Context` | interface | `not-needed` | Nothing to write; optional / default / description are `v.optional(S)`, `v.optional(S, x)`, `v.description("…")` on the field |  |
| `Context` | const | `not-needed` | `v.pipe(v.optional(v.string()), v.description("Nickname"))` |  |
| `Checks` | type | `standard` | A chain of validator checks: `v.pipe(v.string(), v.minLength(3), v.maxLength(64), v.regex(/^[a-z]+$/))` |  |
| `Declaration` | interface | `not-needed` | No portable node; the schema value itself: `v.instance(Date)` | No AST node classes |
| `Declaration` | const | `standard` | `v.instance(Date)` | Build schemas with the validator; there are no AST nodes to instantiate |
| `Null` | interface | `not-needed` | The JSON Schema node where `node.type === "null"` | No AST node classes |
| `Null` | const | `standard` | `v.null()` | Build schemas with the validator; there are no AST nodes to instantiate |
| `null` | re-export | `standard` | `v.null()` | Singleton node → the validator constructor |
| `Undefined` | interface | `not-needed` | No portable node; the schema value itself: `v.undefined()` | No AST node classes |
| `Undefined` | const | `standard` | `v.undefined()` | Build schemas with the validator; there are no AST nodes to instantiate |
| `undefined` | re-export | `standard` | `v.undefined()` | Singleton node → the validator constructor |
| `Void` | interface | `not-needed` | No portable node; the schema value itself: `v.void()` | No AST node classes |
| `Void` | const | `standard` | `v.void()` | Build schemas with the validator; there are no AST nodes to instantiate |
| `void` | re-export | `standard` | `v.void()` | Singleton node → the validator constructor |
| `Never` | interface | `not-needed` | The JSON Schema node where `"not" in node && Object.keys(node.not).length === 0` | No AST node classes |
| `Never` | const | `standard` | `v.never()` | Build schemas with the validator; there are no AST nodes to instantiate |
| `never` | const | `standard` | `v.never()` | Singleton node → the validator constructor |
| `Any` | interface | `not-needed` | The JSON Schema node where `Object.keys(node).length === 0` | No AST node classes |
| `Any` | const | `standard` | `v.any()` | Build schemas with the validator; there are no AST nodes to instantiate |
| `any` | const | `standard` | `v.any()` | Singleton node → the validator constructor |
| `Unknown` | interface | `not-needed` | The JSON Schema node where `Object.keys(node).length === 0` | No AST node classes |
| `Unknown` | const | `standard` | `v.unknown()` | Build schemas with the validator; there are no AST nodes to instantiate |
| `unknown` | const | `standard` | `v.unknown()` | Singleton node → the validator constructor |
| `ObjectKeyword` | interface | `not-needed` | No portable node; the schema value itself: `v.custom<object>((x) => typeof x === "object" && x !== null)` | No AST node classes |
| `ObjectKeyword` | const | `standard` | `v.custom<object>((x) => typeof x === "object" && x !== null)` | Build schemas with the validator; there are no AST nodes to instantiate |
| `objectKeyword` | const | `standard` | `v.custom<object>((x) => typeof x === "object" && x !== null)` | Singleton node → the validator constructor |
| `Enum` | interface | `not-needed` | The JSON Schema node where `Array.isArray(node.enum)` | No AST node classes |
| `Enum` | const | `standard` | `v.picklist(["a", "b"])` | Build schemas with the validator; there are no AST nodes to instantiate |
| `TemplateLiteral` | interface | `not-needed` | The JSON Schema node where `node.type === "string" && "pattern" in node` | No AST node classes |
| `TemplateLiteral` | const | `standard` | `v.pipe(v.string(), v.regex(/^id_-?\d+(?:\.\d+)?$/))` | Build schemas with the validator; there are no AST nodes to instantiate |
| `templateLiteralParser` | function | `standard` | `v.pipe(v.string(), v.regex(/^id_(\d+)$/), v.transform((s) => Number(s.slice(3))))` |  |
| `UniqueSymbol` | interface | `not-needed` | No portable node; the schema value itself: `v.custom<typeof marker>((x) => x === marker)` | No AST node classes |
| `UniqueSymbol` | const | `standard` | `v.custom<typeof marker>((x) => x === marker)` | Build schemas with the validator; there are no AST nodes to instantiate |
| `LiteralValue` | type | `platform` | `type LiteralValue = string \| number \| boolean \| bigint` |  |
| `Literal` | interface | `not-needed` | The JSON Schema node where `"const" in node` | No AST node classes |
| `Literal` | const | `standard` | `v.literal("on")` | Build schemas with the validator; there are no AST nodes to instantiate |
| `String` | interface | `not-needed` | The JSON Schema node where `node.type === "string"` | No AST node classes |
| `String` | const | `standard` | `v.string()` | Build schemas with the validator; there are no AST nodes to instantiate |
| `string` | const | `standard` | `v.string()` | Singleton node → the validator constructor |
| `Number` | interface | `not-needed` | The JSON Schema node where `node.type === "number" \|\| node.type === "integer"` | No AST node classes |
| `Number` | const | `standard` | `v.number()` | Build schemas with the validator; there are no AST nodes to instantiate |
| `number` | const | `standard` | `v.number()` | Singleton node → the validator constructor |
| `Boolean` | interface | `not-needed` | The JSON Schema node where `node.type === "boolean"` | No AST node classes |
| `Boolean` | const | `standard` | `v.boolean()` | Build schemas with the validator; there are no AST nodes to instantiate |
| `boolean` | const | `standard` | `v.boolean()` | Singleton node → the validator constructor |
| `Symbol` | interface | `not-needed` | No portable node; the schema value itself: `v.symbol()` | No AST node classes |
| `Symbol` | const | `standard` | `v.symbol()` | Build schemas with the validator; there are no AST nodes to instantiate |
| `symbol` | const | `standard` | `v.symbol()` | Singleton node → the validator constructor |
| `BigInt` | interface | `not-needed` | No portable node; the schema value itself: `v.bigint()` | No AST node classes |
| `BigInt` | const | `standard` | `v.bigint()` | Build schemas with the validator; there are no AST nodes to instantiate |
| `bigInt` | const | `standard` | `v.bigint()` | Singleton node → the validator constructor |
| `Arrays` | interface | `not-needed` | The JSON Schema node where `node.type === "array"` | No AST node classes |
| `Arrays` | const | `standard` | `v.array(v.string())` | Build schemas with the validator; there are no AST nodes to instantiate |
| `stepArray` | function | `not-needed` | Nothing to write; this is validator-internal work behind `await schema["~standard"].validate(input)` | Array parsing step |
| `parseArray` | const | `not-needed` | Nothing to write; this is validator-internal work behind `await schema["~standard"].validate(input)` | Array parser |
| `FINITE_PATTERN` | const | `platform` | `/^[+-]?\d*\.?\d+(?:[Ee][+-]?\d+)?$/` | A regex literal |
| `getIndexSignatureKeys` | function | `platform` | `Object.keys(input).filter((k) => keyPattern.test(k))` | Keys matching a record's key schema |
| `PropertySignature` | interface | `standard` | JSON Schema: an entry of `node.properties` plus membership in `node.required` |  |
| `PropertySignature` | const | `standard` | `v.object({ name: v.string(), nick: v.optional(v.string()) })` (one field per property) |  |
| `IndexSignature` | interface | `standard` | JSON Schema: `node.additionalProperties` / `node.patternProperties` |  |
| `IndexSignature` | const | `standard` | `v.record(v.string(), v.number())` |  |
| `Objects` | interface | `not-needed` | The JSON Schema node where `node.type === "object"` | No AST node classes |
| `Objects` | const | `standard` | `v.object({ id: v.string() })` | Build schemas with the validator; there are no AST nodes to instantiate |
| `stepProperty` | function | `not-needed` | Nothing to write; this is validator-internal work behind `await schema["~standard"].validate(input)` | Property parsing step |
| `parseProperties` | const | `not-needed` | Nothing to write; this is validator-internal work behind `await schema["~standard"].validate(input)` | Object parser |
| `struct` | function | `standard` | `v.object({ id: v.string(), age: v.number() })` |  |
| `getAST` | function | `standard` | `toJsonSchema(User)` for a portable tree; `User.def` for the validator's own | Or the Standard JSON Schema interface (Q-C11-08) |
| `tuple` | function | `standard` | `v.tuple([v.string(), v.number()])` |  |
| `union` | function | `standard` | `v.union([v.string(), v.number()])` |  |
| `structWithRest` | function | `standard` | `v.objectWithRest({ id: v.string() }, v.number())` |  |
| `tupleWithRest` | function | `standard` | `v.tupleWithRest([v.string()], v.number())` |  |
| `mutable` | function | `not-needed` | `type Draft = { -readonly [K in keyof User]: User[K] }` | Mutability is type-level |
| `Sentinel` | type | `not-needed` | Nothing to write; this is validator-internal work behind `await schema["~standard"].validate(input)` | Union discrimination data |
| `toCandidate` | const | `not-needed` | Nothing to write; this is validator-internal work behind `await schema["~standard"].validate(input)` | Union discrimination |
| `collectSentinels` | function | `not-needed` | Nothing to write; this is validator-internal work behind `await schema["~standard"].validate(input)` | Union discrimination |
| `CandidateIndex` | type | `not-needed` | Nothing to write; this is validator-internal work behind `await schema["~standard"].validate(input)` | Union discrimination index |
| `requiresOwnProperty` | const | `not-needed` | Nothing to write; this is validator-internal work behind `await schema["~standard"].validate(input)` | Union discrimination |
| `getCandidateIndex` | function | `not-needed` | Nothing to write; this is validator-internal work behind `await schema["~standard"].validate(input)` | Union discrimination index |
| `Union` | interface | `not-needed` | The JSON Schema node where `Array.isArray(node.anyOf) \|\| Array.isArray(node.oneOf)` | No AST node classes |
| `UnionOptions` | interface | `standard` | `v.union([...])` (first match) vs `v.variant("type", [...])` (by tag) vs `v.union([...])` (exactly one), where the validator offers them |  |
| `Union` | const | `standard` | `v.union([v.string(), v.number()])` | Build schemas with the validator; there are no AST nodes to instantiate |
| `Suspend` | interface | `not-needed` | The JSON Schema node where `typeof node.$ref === "string"` | No AST node classes |
| `Suspend` | const | `standard` | `v.lazy(() => Node)` | Build schemas with the validator; there are no AST nodes to instantiate |
| `Filter` | interface | `standard` | A refinement: the function passed to `v.check(pred, message)` |  |
| `Filter` | const | `standard` | `v.pipe(v.number(), v.check((n) => n % 2 === 0, "must be even"))` |  |
| `FilterGroup` | interface | `standard` | A chain of checks: `v.pipe(v.string(), v.minLength(8), v.regex(/\d/))` |  |
| `FilterGroup` | const | `standard` | `v.pipe(v.string(), v.minLength(8), v.regex(/[A-Z]/), v.regex(/\d/))` |  |
| `Check` | type | `standard` | Any validator check: `.min(1)`, `.regex(re)`, `v.check(fn)` |  |
| `makeFilter` | function | `standard` | `v.pipe(v.string(), v.check((s) => s.length % 2 === 0, "even length expected"))` |  |
| `makeFilterByGuard` | function | `standard` | `v.pipe(v.unknown(), v.check((x): x is Money => x instanceof Money))` |  |
| `isFinite` | function | `standard` | `v.pipe(v.number(), v.finite())` |  |
| `finite` | const | `standard` | `v.pipe(v.number(), v.finite())` |  |
| `isPattern` | function | `standard` | `v.pipe(v.string(), v.regex(/^[a-z0-9-]+$/))` |  |
| `getContextOwner` | function | `not-needed` | Nothing to write; this is validator-internal work behind `await schema["~standard"].validate(input)` | AST traversal helper |
| `replaceEncoding` | function | `not-needed` | Nothing to write; this is validator-internal work behind `await schema["~standard"].validate(input)` | AST rewrite |
| `replaceContext` | function | `not-needed` | Nothing to write; this is validator-internal work behind `await schema["~standard"].validate(input)` | AST rewrite |
| `getLastEncoding` | function | `not-needed` | Nothing to write; this is validator-internal work behind `await schema["~standard"].validate(input)` | AST traversal helper |
| `annotate` | function | `standard` | `v.pipe(v.string(), v.metadata({ title: "Email" }))` |  |
| `replaceChecks` | function | `not-needed` | Nothing to write; this is validator-internal work behind `await schema["~standard"].validate(input)` | AST rewrite |
| `appendChecks` | function | `standard` | `Base.min(3)` (checks chain on the schema value) | Schemas are immutable; chaining returns a new one |
| `mapLink` | function | `not-needed` | Nothing to write; this is validator-internal work behind `await schema["~standard"].validate(input)` | AST rewrite |
| `applyToLastLink` | function | `not-needed` | Nothing to write; this is validator-internal work behind `await schema["~standard"].validate(input)` | AST rewrite |
| `replaceContextLastLink` | function | `not-needed` | Nothing to write; this is validator-internal work behind `await schema["~standard"].validate(input)` | AST rewrite |
| `applyToSelfOrLastLinkEncoding` | function | `not-needed` | Nothing to write; this is validator-internal work behind `await schema["~standard"].validate(input)` | AST rewrite |
| `applyToSelfOrLastLinkEncodingIdempotent` | function | `not-needed` | Nothing to write; this is validator-internal work behind `await schema["~standard"].validate(input)` | AST rewrite |
| `middlewareDecoding` | function | `core` | `recover(decode(User)(input), { ParseError: () => fallback })` | Wrap the decode op |
| `middlewareEncoding` | function | `open` | Q-C08-11 (encode direction). Today: `const wire = toWire(user)` and wrap that call | Encode direction undecided |
| `mapOrSame` | function | `platform` | `const next = xs.map(f); const out = next.every((x, i) => x === xs[i]) ? xs : next` | Keep the reference when nothing changed |
| `annotateKey` | function | `standard` | `v.object({ email: v.pipe(v.string(), v.description("Login address")) })` |  |
| `optionalKey` | const | `standard` | `v.optional(v.string())` |  |
| `optional` | const | `standard` | `v.optional(v.string())` |  |
| `mutableKey` | const | `not-needed` | Nothing to write; drop `readonly` in your own type alias | Type-level only |
| `withConstructorDefault` | function | `standard` | `v.optional(v.string(), "member")` |  |
| `decodeTo` | function | `standard` | `v.pipe(v.string(), v.pipe(v.unknown(), v.transform(Number), v.number()))` |  |
| `record` | function | `standard` | `v.record(v.string(), v.number())` |  |
| `isOptional` | function | `standard` | JSON Schema: `!(node.required ?? []).includes(key)` |  |
| `isMutable` | function | `not-needed` | Nothing to check; mutability is not part of a runtime schema |  |
| `toType` | const | `standard` | `type User = v.InferOutput<typeof UserSchema>` |  |
| `toEncoded` | const | `standard` | `type UserWire = v.InferInput<typeof UserSchema>` |  |
| `flip` | const | `open` | Q-C08-11 (encode direction). Today: a validator codec `{ schema: v.pipe(a, v.transform(decode)), encode }` and `codec.encode(value)` | Encode direction undecided |
| `parameterFromPropertyKey` | const | `not-needed` | Nothing to write; this is validator-internal work behind `await schema["~standard"].validate(input)` | Record key handling |
| `parameterFromString` | const | `not-needed` | Nothing to write; this is validator-internal work behind `await schema["~standard"].validate(input)` | Record key handling |
| `STRING_PATTERN` | const | `platform` | `/^[\s\S]*$/` | A regex literal |
| `isStringFinite` | function | `standard` | `v.pipe(v.string(), v.check((s) => s.trim() !== "" && Number.isFinite(Number(s))))` |  |
| `isStringBigInt` | function | `standard` | `v.pipe(v.string(), v.regex(/^-?\d+$/))` |  |
| `bigIntString` | const | `standard` | `v.pipe(v.string(), v.regex(/^-?\d+$/))` |  |
| `symbolString` | const | `standard` | `v.pipe(v.string(), v.regex(/^Symbol\((.*)\)$/))` |  |
| `isStringSymbol` | function | `standard` | `v.pipe(v.string(), v.regex(/^Symbol\((.*)\)$/))` |  |
| `collectIssues` | function | `not-needed` | Nothing to write; this is validator-internal work behind `await schema["~standard"].validate(input)` | Issue collection |
| `runChecks` | function | `not-needed` | Nothing to write; this is validator-internal work behind `await schema["~standard"].validate(input)` | Check runner |
| `ConstructorDescriptor` | interface | `not-needed` | Nothing to write; this is validator-internal work behind `await schema["~standard"].validate(input)` | Class-schema construction |
| `getConstructorDescriptor` | function | `not-needed` | Nothing to write; this is validator-internal work behind `await schema["~standard"].validate(input)` | Class-schema construction |
| `resolve` | const | `standard` | `v.getMetadata(User)` (all metadata of a schema) | Validator metadata registry; JSON Schema carries `title` / `description` |
| `resolveAt` | const | `standard` | `v.getMetadata(User)?.examples` |  |
| `resolveIdentifier` | const | `standard` | `v.getMetadata(User)?.id` |  |
| `resolveTitle` | const | `standard` | `v.getMetadata(User)?.title` |  |
| `resolveDescription` | const | `standard` | `User.description` |  |
| `isJson` | function | `standard` | `v.safeParse(v.pipe(v.string(), v.parseJson()), x).success` |  |
| `Json` | const | `standard` | `v.pipe(v.string(), v.parseJson())` |  |
| `MutableJson` | const | `standard` | `v.pipe(v.string(), v.parseJson())` |  |
| `unknownToJson` | const | `platform` | `JSON.parse(JSON.stringify(value))` | Drops what JSON cannot carry |
| `objectKeywordToJson` | const | `platform` | `JSON.parse(JSON.stringify(obj))` |  |
| `isStringTree` | function | `platform` | `const isTree = (root: unknown): boolean => { const seen = new Set<object>(); const stack: unknown[] = [root]; while (stack.length) { const x = stack.pop(); if (typeof x === "string" \|\| x === undefined) continue; if (typeof x !== "object" \|\| x === null) return false; if (seen.has(x)) continue; seen.add(x); for (const k of Object.keys(x)) stack.push((x as Record<string, unknown>)[k]); } return true }` | Iterative and cycle-safe (visited set), so a 25 000-deep input, cycles and DAGs do not overflow the stack (B-SchemaAST-schema04-05, Q-B-schema04-07) |
| `unknownToStringTree` | const | `platform` | `Object.fromEntries(formData)` / `Object.fromEntries(url.searchParams)` (string-only inputs already are string trees) |  |

## You already have this

A compiler front end for data validation. Useful if you are writing a validator; better-effect is not.

**The concept is gone; write this instead** (`not-needed`, 57)

- `SchemaAST.AST` → The portable tree is JSON Schema: `const node = toJsonSchema(User)` (type `JSONSchema7` / the emitter's own type)
- `SchemaAST.isAST` → `typeof node === "object" && node !== null` on a JSON Schema node; for schemas: `"~standard" in x`
- `SchemaAST.Link` (interface) → Nothing to write; a transform step is the function you pass to `v.transform(fn)`
- `SchemaAST.Link` (const) → `v.pipe(v.string(), v.transform((s) => Number(s)))`
- `SchemaAST.Encoding` → Nothing to write; a chain of transforms is `v.pipe(S, a, b)` in the validator
- `SchemaAST.Context` (interface) → Nothing to write; optional / default / description are `v.optional(S)`, `v.optional(S, x)`, `v.description("…")` on the field
- `SchemaAST.Context` (const) → `v.pipe(v.optional(v.string()), v.description("Nickname"))`
- `SchemaAST.Declaration` (interface) → No portable node; the schema value itself: `v.instance(Date)`
- `SchemaAST.Null` (interface) → The JSON Schema node where `node.type === "null"`
- `SchemaAST.Undefined` (interface) → No portable node; the schema value itself: `v.undefined()`
- `SchemaAST.Void` (interface) → No portable node; the schema value itself: `v.void()`
- `SchemaAST.Never` (interface) → The JSON Schema node where `"not" in node && Object.keys(node.not).length === 0`
- `SchemaAST.Any` (interface) → The JSON Schema node where `Object.keys(node).length === 0`
- `SchemaAST.Unknown` (interface) → The JSON Schema node where `Object.keys(node).length === 0`
- `SchemaAST.ObjectKeyword` (interface) → No portable node; the schema value itself: `v.custom<object>((x) => typeof x === "object" && x !== null)`
- `SchemaAST.Enum` (interface) → The JSON Schema node where `Array.isArray(node.enum)`
- `SchemaAST.TemplateLiteral` (interface) → The JSON Schema node where `node.type === "string" && "pattern" in node`
- `SchemaAST.UniqueSymbol` (interface) → No portable node; the schema value itself: `v.custom<typeof marker>((x) => x === marker)`
- `SchemaAST.Literal` (interface) → The JSON Schema node where `"const" in node`
- `SchemaAST.String` (interface) → The JSON Schema node where `node.type === "string"`
- `SchemaAST.Number` (interface) → The JSON Schema node where `node.type === "number" || node.type === "integer"`
- `SchemaAST.Boolean` (interface) → The JSON Schema node where `node.type === "boolean"`
- `SchemaAST.Symbol` (interface) → No portable node; the schema value itself: `v.symbol()`
- `SchemaAST.BigInt` (interface) → No portable node; the schema value itself: `v.bigint()`
- `SchemaAST.Arrays` (interface) → The JSON Schema node where `node.type === "array"`
- `SchemaAST.stepArray` → Nothing to write; this is validator-internal work behind `await schema["~standard"].validate(input)`
- `SchemaAST.parseArray` → Nothing to write; this is validator-internal work behind `await schema["~standard"].validate(input)`
- `SchemaAST.Objects` (interface) → The JSON Schema node where `node.type === "object"`
- `SchemaAST.stepProperty` → Nothing to write; this is validator-internal work behind `await schema["~standard"].validate(input)`
- `SchemaAST.parseProperties` → Nothing to write; this is validator-internal work behind `await schema["~standard"].validate(input)`
- `SchemaAST.mutable` → `type Draft = { -readonly [K in keyof User]: User[K] }`
- `SchemaAST.Sentinel` → Nothing to write; this is validator-internal work behind `await schema["~standard"].validate(input)`
- `SchemaAST.toCandidate` → Nothing to write; this is validator-internal work behind `await schema["~standard"].validate(input)`
- `SchemaAST.collectSentinels` → Nothing to write; this is validator-internal work behind `await schema["~standard"].validate(input)`
- `SchemaAST.CandidateIndex` → Nothing to write; this is validator-internal work behind `await schema["~standard"].validate(input)`
- `SchemaAST.requiresOwnProperty` → Nothing to write; this is validator-internal work behind `await schema["~standard"].validate(input)`
- `SchemaAST.getCandidateIndex` → Nothing to write; this is validator-internal work behind `await schema["~standard"].validate(input)`
- `SchemaAST.Union` (interface) → The JSON Schema node where `Array.isArray(node.anyOf) || Array.isArray(node.oneOf)`
- `SchemaAST.Suspend` (interface) → The JSON Schema node where `typeof node.$ref === "string"`
- `SchemaAST.getContextOwner` → Nothing to write; this is validator-internal work behind `await schema["~standard"].validate(input)`
- `SchemaAST.replaceEncoding` → Nothing to write; this is validator-internal work behind `await schema["~standard"].validate(input)`
- `SchemaAST.replaceContext` → Nothing to write; this is validator-internal work behind `await schema["~standard"].validate(input)`
- `SchemaAST.getLastEncoding` → Nothing to write; this is validator-internal work behind `await schema["~standard"].validate(input)`
- `SchemaAST.replaceChecks` → Nothing to write; this is validator-internal work behind `await schema["~standard"].validate(input)`
- `SchemaAST.mapLink` → Nothing to write; this is validator-internal work behind `await schema["~standard"].validate(input)`
- `SchemaAST.applyToLastLink` → Nothing to write; this is validator-internal work behind `await schema["~standard"].validate(input)`
- `SchemaAST.replaceContextLastLink` → Nothing to write; this is validator-internal work behind `await schema["~standard"].validate(input)`
- `SchemaAST.applyToSelfOrLastLinkEncoding` → Nothing to write; this is validator-internal work behind `await schema["~standard"].validate(input)`
- `SchemaAST.applyToSelfOrLastLinkEncodingIdempotent` → Nothing to write; this is validator-internal work behind `await schema["~standard"].validate(input)`
- `SchemaAST.mutableKey` → Nothing to write; drop `readonly` in your own type alias
- `SchemaAST.isMutable` → Nothing to check; mutability is not part of a runtime schema
- `SchemaAST.parameterFromPropertyKey` → Nothing to write; this is validator-internal work behind `await schema["~standard"].validate(input)`
- `SchemaAST.parameterFromString` → Nothing to write; this is validator-internal work behind `await schema["~standard"].validate(input)`
- `SchemaAST.collectIssues` → Nothing to write; this is validator-internal work behind `await schema["~standard"].validate(input)`
- `SchemaAST.runChecks` → Nothing to write; this is validator-internal work behind `await schema["~standard"].validate(input)`
- `SchemaAST.ConstructorDescriptor` → Nothing to write; this is validator-internal work behind `await schema["~standard"].validate(input)`
- `SchemaAST.getConstructorDescriptor` → Nothing to write; this is validator-internal work behind `await schema["~standard"].validate(input)`

**The platform already does it** (`platform`, 9)

- `SchemaAST.LiteralValue` → `type LiteralValue = string | number | boolean | bigint`
- `SchemaAST.FINITE_PATTERN` → `/^[+-]?\d*\.?\d+(?:[Ee][+-]?\d+)?$/`
- `SchemaAST.getIndexSignatureKeys` → `Object.keys(input).filter((k) => keyPattern.test(k))`
- `SchemaAST.mapOrSame` → `const next = xs.map(f); const out = next.every((x, i) => x === xs[i]) ? xs : next`
- `SchemaAST.STRING_PATTERN` → `/^[\s\S]*$/`
- `SchemaAST.unknownToJson` → `JSON.parse(JSON.stringify(value))`
- `SchemaAST.objectKeywordToJson` → `JSON.parse(JSON.stringify(obj))`
- `SchemaAST.isStringTree` → `const isTree = (root: unknown): boolean => { const seen = new Set<object>(); const stack: unknown[] = [root]; while (stack.length) { const x = stack.pop(); if (typeof x === "string" || x === undefined) continue; if (typeof x !== "object" || x === null) return false; if (seen.has(x)) continue; seen.add(x); for (const k of Object.keys(x)) stack.push((x as Record<string, unknown>)[k]); } return true }`
- `SchemaAST.unknownToStringTree` → `Object.fromEntries(formData)` / `Object.fromEntries(url.searchParams)` (string-only inputs already are string trees)

**An open standard covers it** (`standard`, 103)

- `SchemaAST.isDeclaration` → Not expressible in JSON Schema; validator: `schema.def.type === "custom"`
- `SchemaAST.isNull` → JSON Schema: `node.type === "null"`; validator: `schema.def.type === "null"`
- `SchemaAST.isUndefined` → Not expressible in JSON Schema; validator: `schema.def.type === "undefined"`
- `SchemaAST.isVoid` → Not expressible in JSON Schema; validator: `schema.def.type === "void"`
- `SchemaAST.isNever` → JSON Schema: `"not" in node && Object.keys(node.not).length === 0`; validator: `schema.def.type === "never"`
- `SchemaAST.isUnknown` → JSON Schema: `Object.keys(node).length === 0`; validator: `schema.def.type === "unknown"`
- `SchemaAST.isAny` → JSON Schema: `Object.keys(node).length === 0`; validator: `schema.def.type === "any"`
- `SchemaAST.isString` → JSON Schema: `node.type === "string"`; validator: `schema.def.type === "string"`
- `SchemaAST.isNumber` → JSON Schema: `node.type === "number" || node.type === "integer"`; validator: `schema.def.type === "number"`
- `SchemaAST.isBoolean` → JSON Schema: `node.type === "boolean"`; validator: `schema.def.type === "boolean"`
- `SchemaAST.isBigInt` → Not expressible in JSON Schema; validator: `schema.def.type === "bigint"`
- `SchemaAST.isSymbol` → Not expressible in JSON Schema; validator: `schema.def.type === "symbol"`
- `SchemaAST.isLiteral` → JSON Schema: `"const" in node`; validator: `schema.def.type === "literal"`
- `SchemaAST.isUniqueSymbol` → Not expressible in JSON Schema; validator: `schema.def.type === "custom"`
- `SchemaAST.isObjectKeyword` → Not expressible in JSON Schema; validator: `schema.def.type === "custom"`
- `SchemaAST.isEnum` → JSON Schema: `Array.isArray(node.enum)`; validator: `schema.def.type === "enum"`
- `SchemaAST.isTemplateLiteral` → JSON Schema: `node.type === "string" && "pattern" in node`; validator: `schema.def.type === "template_literal"`
- `SchemaAST.isArrays` → JSON Schema: `node.type === "array"`; validator: `schema.def.type === "array"`
- `SchemaAST.isObjects` → JSON Schema: `node.type === "object"`; validator: `schema.def.type === "object"`
- `SchemaAST.isUnion` → JSON Schema: `Array.isArray(node.anyOf) || Array.isArray(node.oneOf)`; validator: `schema.def.type === "union"`
- `SchemaAST.isSuspend` → JSON Schema: `typeof node.$ref === "string"`; validator: `schema.def.type === "lazy"`
- `SchemaAST.ParseOptions` → Validator parse options: `User.parse(input, { reportInput: false })`; for unknown keys pick `v.strictObject` / `v.looseObject` in the schema
- `SchemaAST.defaultParseOptions` → `v.parse(User, input)` (the validator's defaults)
- `SchemaAST.Checks` → A chain of validator checks: `v.pipe(v.string(), v.minLength(3), v.maxLength(64), v.regex(/^[a-z]+$/))`
- `SchemaAST.Declaration` (const) → `v.instance(Date)`
- `SchemaAST.Null` (const) → `v.null()`
- `SchemaAST.null` → `v.null()`
- `SchemaAST.Undefined` (const) → `v.undefined()`
- `SchemaAST.undefined` → `v.undefined()`
- `SchemaAST.Void` (const) → `v.void()`
- `SchemaAST.void` → `v.void()`
- `SchemaAST.Never` (const) → `v.never()`
- `SchemaAST.never` → `v.never()`
- `SchemaAST.Any` (const) → `v.any()`
- `SchemaAST.any` → `v.any()`
- `SchemaAST.Unknown` (const) → `v.unknown()`
- `SchemaAST.unknown` → `v.unknown()`
- `SchemaAST.ObjectKeyword` (const) → `v.custom<object>((x) => typeof x === "object" && x !== null)`
- `SchemaAST.objectKeyword` → `v.custom<object>((x) => typeof x === "object" && x !== null)`
- `SchemaAST.Enum` (const) → `v.picklist(["a", "b"])`
- `SchemaAST.TemplateLiteral` (const) → `v.pipe(v.string(), v.regex(/^id_-?\d+(?:\.\d+)?$/))`
- `SchemaAST.templateLiteralParser` → `v.pipe(v.string(), v.regex(/^id_(\d+)$/), v.transform((s) => Number(s.slice(3))))`
- `SchemaAST.UniqueSymbol` (const) → `v.custom<typeof marker>((x) => x === marker)`
- `SchemaAST.Literal` (const) → `v.literal("on")`
- `SchemaAST.String` (const) → `v.string()`
- `SchemaAST.string` → `v.string()`
- `SchemaAST.Number` (const) → `v.number()`
- `SchemaAST.number` → `v.number()`
- `SchemaAST.Boolean` (const) → `v.boolean()`
- `SchemaAST.boolean` → `v.boolean()`
- `SchemaAST.Symbol` (const) → `v.symbol()`
- `SchemaAST.symbol` → `v.symbol()`
- `SchemaAST.BigInt` (const) → `v.bigint()`
- `SchemaAST.bigInt` → `v.bigint()`
- `SchemaAST.Arrays` (const) → `v.array(v.string())`
- `SchemaAST.PropertySignature` (interface) → JSON Schema: an entry of `node.properties` plus membership in `node.required`
- `SchemaAST.PropertySignature` (const) → `v.object({ name: v.string(), nick: v.optional(v.string()) })` (one field per property)
- `SchemaAST.IndexSignature` (interface) → JSON Schema: `node.additionalProperties` / `node.patternProperties`
- `SchemaAST.IndexSignature` (const) → `v.record(v.string(), v.number())`
- `SchemaAST.Objects` (const) → `v.object({ id: v.string() })`
- `SchemaAST.struct` → `v.object({ id: v.string(), age: v.number() })`
- `SchemaAST.getAST` → `toJsonSchema(User)` for a portable tree; `User.def` for the validator's own
- `SchemaAST.tuple` → `v.tuple([v.string(), v.number()])`
- `SchemaAST.union` → `v.union([v.string(), v.number()])`
- `SchemaAST.structWithRest` → `v.objectWithRest({ id: v.string() }, v.number())`
- `SchemaAST.tupleWithRest` → `v.tupleWithRest([v.string()], v.number())`
- `SchemaAST.UnionOptions` → `v.union([...])` (first match) vs `v.variant("type", [...])` (by tag) vs `v.union([...])` (exactly one), where the validator offers them
- `SchemaAST.Union` (const) → `v.union([v.string(), v.number()])`
- `SchemaAST.Suspend` (const) → `v.lazy(() => Node)`
- `SchemaAST.Filter` (interface) → A refinement: the function passed to `v.check(pred, message)`
- `SchemaAST.Filter` (const) → `v.pipe(v.number(), v.check((n) => n % 2 === 0, "must be even"))`
- `SchemaAST.FilterGroup` (interface) → A chain of checks: `v.pipe(v.string(), v.minLength(8), v.regex(/\d/))`
- `SchemaAST.FilterGroup` (const) → `v.pipe(v.string(), v.minLength(8), v.regex(/[A-Z]/), v.regex(/\d/))`
- `SchemaAST.Check` → Any validator check: `.min(1)`, `.regex(re)`, `v.check(fn)`
- `SchemaAST.makeFilter` → `v.pipe(v.string(), v.check((s) => s.length % 2 === 0, "even length expected"))`
- `SchemaAST.makeFilterByGuard` → `v.pipe(v.unknown(), v.check((x): x is Money => x instanceof Money))`
- `SchemaAST.isFinite` → `v.pipe(v.number(), v.finite())`
- `SchemaAST.finite` → `v.pipe(v.number(), v.finite())`
- `SchemaAST.isPattern` → `v.pipe(v.string(), v.regex(/^[a-z0-9-]+$/))`
- `SchemaAST.annotate` → `v.pipe(v.string(), v.metadata({ title: "Email" }))`
- `SchemaAST.appendChecks` → `Base.min(3)` (checks chain on the schema value)
- `SchemaAST.annotateKey` → `v.object({ email: v.pipe(v.string(), v.description("Login address")) })`
- `SchemaAST.optionalKey` → `v.optional(v.string())`
- `SchemaAST.optional` → `v.optional(v.string())`
- `SchemaAST.withConstructorDefault` → `v.optional(v.string(), "member")`
- `SchemaAST.decodeTo` → `v.pipe(v.string(), v.pipe(v.unknown(), v.transform(Number), v.number()))`
- `SchemaAST.record` → `v.record(v.string(), v.number())`
- `SchemaAST.isOptional` → JSON Schema: `!(node.required ?? []).includes(key)`
- `SchemaAST.toType` → `type User = v.InferOutput<typeof UserSchema>`
- `SchemaAST.toEncoded` → `type UserWire = v.InferInput<typeof UserSchema>`
- `SchemaAST.isStringFinite` → `v.pipe(v.string(), v.check((s) => s.trim() !== "" && Number.isFinite(Number(s))))`
- `SchemaAST.isStringBigInt` → `v.pipe(v.string(), v.regex(/^-?\d+$/))`
- `SchemaAST.bigIntString` → `v.pipe(v.string(), v.regex(/^-?\d+$/))`
- `SchemaAST.symbolString` → `v.pipe(v.string(), v.regex(/^Symbol\((.*)\)$/))`
- `SchemaAST.isStringSymbol` → `v.pipe(v.string(), v.regex(/^Symbol\((.*)\)$/))`
- `SchemaAST.resolve` → `v.getMetadata(User)` (all metadata of a schema)
- `SchemaAST.resolveAt` → `v.getMetadata(User)?.examples`
- `SchemaAST.resolveIdentifier` → `v.getMetadata(User)?.id`
- `SchemaAST.resolveTitle` → `v.getMetadata(User)?.title`
- `SchemaAST.resolveDescription` → `User.description`
- `SchemaAST.isJson` → `v.safeParse(v.pipe(v.string(), v.parseJson()), x).success`
- `SchemaAST.Json` → `v.pipe(v.string(), v.parseJson())`
- `SchemaAST.MutableJson` → `v.pipe(v.string(), v.parseJson())`

## Use these instead

An AST so that tools can walk schemas. JSON Schema has been the lingua franca for that since 2010.

- Nothing to install: the JSON Schema your validator emits; `switch (node.type)` to walk it
- [zod](https://www.npmjs.com/package/zod): validator with built-in `toJSONSchema` and a metadata registry. Fits because: Standard Schema v1; introspection through plain `schema.def` objects, MIT.
- [@valibot/to-json-schema](https://www.npmjs.com/package/@valibot/to-json-schema): JSON Schema emitter for Valibot schemas. Fits because: same portable output for another Standard Schema validator, MIT.
- [@types/json-schema](https://www.npmjs.com/package/@types/json-schema): TypeScript types (`JSONSchema7`) for walking the emitted tree. Fits because: types only, zero runtime, MIT.

## Notes and gaps

- better-effect has no schema language (DL-03), so there is no AST to expose. Tools that upstream builds on the AST (JSON Schema, arbitraries, pretty printers, equivalences) either read JSON Schema or belong to the validator.
- Guards (`isString`, `isUnion`, …) are shown twice: as a test on a JSON Schema node, which is portable across validators, and as a validator-specific check (`schema.def.type`, Zod-like) for kinds JSON Schema cannot express (`bigint`, `symbol`, `undefined`).
- The parsing machinery (steps, check runner, union candidate index) is internal to whichever validator is used; the only call better-effect makes is `schema["~standard"].validate(input)` inside `decode`.
- Encoding-chain rewrites follow Q-C08-11 (encode direction); JSON Schema access follows Q-C11-08.

---
<!-- file: api/packages/effect/SchemaGetter.md -->

# packages/effect/SchemaGetter → better-effect

Upstream purpose: The building block of upstream transformations: a "getter" is one direction of a conversion (possibly failing, possibly effectful, aware of missing keys), with a catalogue of ready-made getters for coercion, string case, JSON, base64/hex, URI components, key-value splitting, form data and URL params.

Module disposition: not-needed → a plain function passed to the validator's `v.transform(fn)` / `v.pipe(S, schema)`; most catalogue entries are one platform call

Package fate: see package summary

## Exports (60)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Passthrough` | interface | `not-needed` | `(x) => x` (or simply no transform) | Marker type for identity getters |
| `Transform` | interface | `not-needed` | `(wire: string) => Number(wire)`: a plain function type `(a: A) => B` |  |
| `TransformOptional` | interface | `not-needed` | `(x: string \| undefined) => x ?? "default"` | `undefined` models a missing key |
| `TransformEffect` | interface | `not-needed` | Decode first, then an op: `const dto = await use(decode(Dto)(input)); const user = await use(loadUser(dto.id));` | No effects inside schemas |
| `TransformOptionalEffect` | interface | `not-needed` | Decode first, then an op on the possibly-missing field: `if (dto.ref !== undefined) await use(resolve(dto.ref))` | Same |
| `Getter` | type | `not-needed` | `type Convert<A, B> = (a: A) => B` | A function type |
| `run` | const | `platform` | `const out = convert(input)` | Call the function |
| `compose` | const | `platform` | `(x) => g(f(x))` |  |
| `map` | const | `platform` | `(x) => f(convert(x))` |  |
| `succeed` | function | `platform` | `() => value` |  |
| `fail` | function | `standard` | `v.pipe(v.string(), v.rawTransform(({ addIssue, NEVER }) => { addIssue({ message: "not allowed" }); return NEVER; }))` | Report an issue from a transform |
| `forbidden` | function | `standard` | `v.never()` | A direction that must not be used; for encode see Q-C08-11 |
| `forbiddenEncoding` | const | `open` | Q-C08-11 (encode direction). Today: simply do not write a `toWire` for that type | Encode direction undecided |
| `passthrough` | function | `platform` | `(x) => x` |  |
| `passthroughSupertype` | function | `platform` | `(x: Dog): Animal => x` | Subtyping needs no function |
| `passthroughSubtype` | function | `platform` | `(x) => x as Dog` | An assertion; prefer a refinement |
| `required` | function | `standard` | `v.object({ id: v.string() })` | Keys are required unless marked `v.optional(S)` |
| `checkEffect` | function | `not-needed` | After decoding: `if (!(await use(isAllowed(dto.email)))) return fail(new Rejected())` | Effectful checks are ops, not schema parts |
| `transform` | function | `standard` | `v.pipe(v.string(), v.transform((s) => s.length))` |  |
| `transformEffect` | function | `not-needed` | `const n = await use(decode(Id)(input)); const row = await use(load(n));` | No effects inside schemas |
| `transformOptional` | function | `standard` | `v.pipe(v.optional(v.string()), v.transform((s) => s ?? "n/a"))` |  |
| `transformOptionalEffect` | function | `not-needed` | `const dto = await use(decode(Dto)(input)); const ref = dto.ref === undefined ? undefined : await use(resolve(dto.ref));` | No effects inside schemas |
| `omit` | function | `standard` | `Dto.omit({ internal: true })` | Or `({ internal, ...rest }) => rest` in a transform |
| `withDefault` | function | `standard` | `v.optional(v.string(), "member")` |  |
| `String` | function | `platform` | `String(x)` |  |
| `Number` | function | `platform` | `Number(x)` |  |
| `Boolean` | function | `platform` | `Boolean(x)` |  |
| `BigInt` | function | `platform` | `BigInt(x)` |  |
| `Date` | function | `platform` | `new Date(x)` |  |
| `trim` | function | `platform` | `s.trim()` |  |
| `capitalize` | function | `platform` | `s.charAt(0).toUpperCase() + s.slice(1)` |  |
| `uncapitalize` | function | `platform` | `s.charAt(0).toLowerCase() + s.slice(1)` |  |
| `snakeToCamel` | function | `platform` | `s.replace(/_([a-z0-9])/g, (_, c) => c.toUpperCase())` |  |
| `camelToSnake` | function | `platform` | `s.replace(/[A-Z]/g, (c) => "_" + c.toLowerCase())` |  |
| `toLowerCase` | function | `platform` | `s.toLowerCase()` |  |
| `toUpperCase` | function | `platform` | `s.toUpperCase()` |  |
| `parseJson` | function | `platform` | `JSON.parse(text)` (optionally with a reviver) |  |
| `JsonReplacer` | type | `platform` | `Parameters<typeof JSON.stringify>[1]` |  |
| `stringifyJson` | function | `platform` | `JSON.stringify(value, replacer, space)` |  |
| `splitKeyValue` | function | `platform` | `Object.fromEntries(s.split(",").map((pair) => pair.split("=")))` |  |
| `joinKeyValue` | function | `platform` | `Object.entries(o).map(([k, v]) => k + "=" + v).join(",")` |  |
| `split` | function | `platform` | `s === "" ? [] : s.split(",")` |  |
| `encodeBase64` | function | `platform` | `bytes.toBase64()` (strings: `new TextEncoder().encode(s).toBase64()`) | ES2026; older runtimes `btoa` |
| `encodeBase64Url` | function | `platform` | `bytes.toBase64({ alphabet: "base64url", omitPadding: true })` | Node 24 (C-02; floor is Node ≥ 24, DL-36): `Buffer.from(bytes).toString('base64url')`. |
| `encodeHex` | function | `platform` | `bytes.toHex()` | Node 24 (C-02; floor is Node ≥ 24, DL-36): `Buffer.from(bytes).toString('hex')`. |
| `decodeBase64` | function | `platform` | `Uint8Array.fromBase64(s)` | Node 24 (C-02; floor is Node ≥ 24, DL-36): `new Uint8Array(Buffer.from(s, 'base64'))`. |
| `decodeBase64String` | function | `platform` | `new TextDecoder().decode(Uint8Array.fromBase64(s))` | Node 24 (C-02; floor is Node ≥ 24, DL-36): `new Uint8Array(Buffer.from(s, 'base64'))`. |
| `decodeBase64Url` | function | `platform` | `Uint8Array.fromBase64(s, { alphabet: "base64url" })` | Node 24 (C-02; floor is Node ≥ 24, DL-36): `new Uint8Array(Buffer.from(s, 'base64url'))`. |
| `decodeBase64UrlString` | function | `platform` | `new TextDecoder().decode(Uint8Array.fromBase64(s, { alphabet: "base64url" }))` | Node 24 (C-02; floor is Node ≥ 24, DL-36): `new Uint8Array(Buffer.from(s, 'base64url'))`. |
| `decodeHex` | function | `platform` | `Uint8Array.fromHex(s)` | Node 24 (C-02; floor is Node ≥ 24, DL-36): `new Uint8Array(Buffer.from(s, 'hex'))`. |
| `decodeHexString` | function | `platform` | `new TextDecoder().decode(Uint8Array.fromHex(s))` | Node 24 (C-02; floor is Node ≥ 24, DL-36): `new Uint8Array(Buffer.from(s, 'hex'))`. |
| `encodeUriComponent` | function | `platform` | `encodeURIComponent(s)` |  |
| `decodeUriComponent` | function | `platform` | `decodeURIComponent(s)` | Throws `URIError` on malformed input: catch and report an issue |
| `dateTimeUtcFromInput` | function | `platform` | `Temporal.Instant.from(s)` in application code; without Temporal `new Date(s)` | `@better-effect/*` packages do not depend on Temporal |
| `decodeFormData` | function | `platform` | `Object.fromEntries(formData)` | Repeated keys: `formData.getAll(key)` |
| `encodeFormData` | function | `platform` | `const fd = new FormData(); for (const [k, v] of Object.entries(o)) fd.append(k, v);` |  |
| `decodeURLSearchParams` | function | `platform` | `Object.fromEntries(params)` |  |
| `encodeURLSearchParams` | function | `platform` | `new URLSearchParams(o)` |  |
| `makeTreeRecord` | function | `platform` | `const out: Record<string, unknown> = {}; for (const [path, value] of entries) setPath(out, path.split(/[\[\].]+/).filter(Boolean), value);` | Bracket paths (`user[address][city]`) into a nested object; frameworks and query-string libraries do this |
| `collectBracketPathEntries` | function | `platform` | `[...formData].map(([k, v]) => [k.split(/[\[\].]+/).filter(Boolean), v] as const)` |  |

## You already have this

A named type for "a function from A to B that might fail". The catalogue is mostly `String`, `Number` and `JSON.parse` with introductions.

**The concept is gone; write this instead** (`not-needed`, 9)

- `SchemaGetter.Passthrough` → `(x) => x` (or simply no transform)
- `SchemaGetter.Transform` → `(wire: string) => Number(wire)`: a plain function type `(a: A) => B`
- `SchemaGetter.TransformOptional` → `(x: string | undefined) => x ?? "default"`
- `SchemaGetter.TransformEffect` → Decode first, then an op: `const dto = await use(decode(Dto)(input)); const user = await use(loadUser(dto.id));`
- `SchemaGetter.TransformOptionalEffect` → Decode first, then an op on the possibly-missing field: `if (dto.ref !== undefined) await use(resolve(dto.ref))`
- `SchemaGetter.Getter` → `type Convert<A, B> = (a: A) => B`
- `SchemaGetter.checkEffect` → After decoding: `if (!(await use(isAllowed(dto.email)))) return fail(new Rejected())`
- `SchemaGetter.transformEffect` → `const n = await use(decode(Id)(input)); const row = await use(load(n));`
- `SchemaGetter.transformOptionalEffect` → `const dto = await use(decode(Dto)(input)); const ref = dto.ref === undefined ? undefined : await use(resolve(dto.ref));`

**The platform already does it** (`platform`, 43)

- `SchemaGetter.run` → `const out = convert(input)`
- `SchemaGetter.compose` → `(x) => g(f(x))`
- `SchemaGetter.map` → `(x) => f(convert(x))`
- `SchemaGetter.succeed` → `() => value`
- `SchemaGetter.passthrough` → `(x) => x`
- `SchemaGetter.passthroughSupertype` → `(x: Dog): Animal => x`
- `SchemaGetter.passthroughSubtype` → `(x) => x as Dog`
- `SchemaGetter.String` → `String(x)`
- `SchemaGetter.Number` → `Number(x)`
- `SchemaGetter.Boolean` → `Boolean(x)`
- `SchemaGetter.BigInt` → `BigInt(x)`
- `SchemaGetter.Date` → `new Date(x)`
- `SchemaGetter.trim` → `s.trim()`
- `SchemaGetter.capitalize` → `s.charAt(0).toUpperCase() + s.slice(1)`
- `SchemaGetter.uncapitalize` → `s.charAt(0).toLowerCase() + s.slice(1)`
- `SchemaGetter.snakeToCamel` → `s.replace(/_([a-z0-9])/g, (_, c) => c.toUpperCase())`
- `SchemaGetter.camelToSnake` → `s.replace(/[A-Z]/g, (c) => "_" + c.toLowerCase())`
- `SchemaGetter.toLowerCase` → `s.toLowerCase()`
- `SchemaGetter.toUpperCase` → `s.toUpperCase()`
- `SchemaGetter.parseJson` → `JSON.parse(text)` (optionally with a reviver)
- `SchemaGetter.JsonReplacer` → `Parameters<typeof JSON.stringify>[1]`
- `SchemaGetter.stringifyJson` → `JSON.stringify(value, replacer, space)`
- `SchemaGetter.splitKeyValue` → `Object.fromEntries(s.split(",").map((pair) => pair.split("=")))`
- `SchemaGetter.joinKeyValue` → `Object.entries(o).map(([k, v]) => k + "=" + v).join(",")`
- `SchemaGetter.split` → `s === "" ? [] : s.split(",")`
- `SchemaGetter.encodeBase64` → `bytes.toBase64()` (strings: `new TextEncoder().encode(s).toBase64()`) (Node 24 (C-02; floor is Node ≥ 24, DL-36): `Buffer.from(bytes).toString('base64')`)
- `SchemaGetter.encodeBase64Url` → `bytes.toBase64({ alphabet: "base64url", omitPadding: true })` (Node 24 (C-02; floor is Node ≥ 24, DL-36): `Buffer.from(bytes).toString('base64url')`)
- `SchemaGetter.encodeHex` → `bytes.toHex()` (Node 24 (C-02; floor is Node ≥ 24, DL-36): `Buffer.from(bytes).toString('hex')`)
- `SchemaGetter.decodeBase64` → `Uint8Array.fromBase64(s)` (Node 24 (C-02; floor is Node ≥ 24, DL-36): `new Uint8Array(Buffer.from(s, 'base64'))`)
- `SchemaGetter.decodeBase64String` → `new TextDecoder().decode(Uint8Array.fromBase64(s))` (Node 24 (C-02; floor is Node ≥ 24, DL-36): `new Uint8Array(Buffer.from(s, 'base64'))`)
- `SchemaGetter.decodeBase64Url` → `Uint8Array.fromBase64(s, { alphabet: "base64url" })` (Node 24 (C-02; floor is Node ≥ 24, DL-36): `new Uint8Array(Buffer.from(s, 'base64url'))`)
- `SchemaGetter.decodeBase64UrlString` → `new TextDecoder().decode(Uint8Array.fromBase64(s, { alphabet: "base64url" }))` (Node 24 (C-02; floor is Node ≥ 24, DL-36): `new Uint8Array(Buffer.from(s, 'base64url'))`)
- `SchemaGetter.decodeHex` → `Uint8Array.fromHex(s)` (Node 24 (C-02; floor is Node ≥ 24, DL-36): `new Uint8Array(Buffer.from(s, 'hex'))`)
- `SchemaGetter.decodeHexString` → `new TextDecoder().decode(Uint8Array.fromHex(s))` (Node 24 (C-02; floor is Node ≥ 24, DL-36): `new Uint8Array(Buffer.from(s, 'hex'))`)
- `SchemaGetter.encodeUriComponent` → `encodeURIComponent(s)`
- `SchemaGetter.decodeUriComponent` → `decodeURIComponent(s)`
- `SchemaGetter.dateTimeUtcFromInput` → `Temporal.Instant.from(s)` in application code; without Temporal `new Date(s)`
- `SchemaGetter.decodeFormData` → `Object.fromEntries(formData)`
- `SchemaGetter.encodeFormData` → `const fd = new FormData(); for (const [k, v] of Object.entries(o)) fd.append(k, v);`
- `SchemaGetter.decodeURLSearchParams` → `Object.fromEntries(params)`
- `SchemaGetter.encodeURLSearchParams` → `new URLSearchParams(o)`
- `SchemaGetter.makeTreeRecord` → `const out: Record<string, unknown> = {}; for (const [path, value] of entries) setPath(out, path.split(/[\[\].]+/).filter(Boolean), value);`
- `SchemaGetter.collectBracketPathEntries` → `[...formData].map(([k, v]) => [k.split(/[\[\].]+/).filter(Boolean), v] as const)`

**An open standard covers it** (`standard`, 7)

- `SchemaGetter.fail` → `v.pipe(v.string(), v.rawTransform(({ addIssue, NEVER }) => { addIssue({ message: "not allowed" }); return NEVER; }))`
- `SchemaGetter.forbidden` → `v.never()`
- `SchemaGetter.required` → `v.object({ id: v.string() })`
- `SchemaGetter.transform` → `v.pipe(v.string(), v.transform((s) => s.length))`
- `SchemaGetter.transformOptional` → `v.pipe(v.optional(v.string()), v.transform((s) => s ?? "n/a"))`
- `SchemaGetter.omit` → `Dto.omit({ internal: true })`
- `SchemaGetter.withDefault` → `v.optional(v.string(), "member")`

## Use these instead

Sixty pre-wrapped conversions. The unwrapped originals are on `String.prototype`, `JSON` and `Uint8Array`.

- Nothing to install: `Number()`, `String()`, `JSON.parse` / `JSON.stringify`, `Uint8Array.fromBase64` / `.toBase64()` / `.fromHex` / `.toHex()` (ES2026), `encodeURIComponent`, `Object.fromEntries(formData)`
- [es-toolkit](https://www.npmjs.com/package/es-toolkit): `camelCase`, `snakeCase`, `capitalize` and friends. Fits because: plain string functions for the case conversions, tree-shakeable, MIT.
- [zod](https://www.npmjs.com/package/zod): `.transform`, `.pipe`, `z.coerce.*`, codecs. Fits because: where the functions plug in; Standard Schema v1, MIT.

## Notes and gaps

- A getter is a function. In a validator it goes into `v.transform(fn)`; outside validation it is just called. No wrapper type, no composition operator: `(x) => g(f(x))`.
- Failing conversions report through the validator's issue mechanism (in Zod-like APIs `ctx.addIssue(…)` inside `.transform((x, ctx) => …)`), which `decode` surfaces as `ParseError`.
- Effectful getters (a conversion that needs I/O, such as a lookup) do not belong inside a schema in better-effect: decode first, then run an op on the decoded value. That keeps schemas synchronous and deps visible on the op (CC-03).
- The encode-side helpers (`encodeBase64`, `stringifyJson`, `encodeFormData`, …) are plain calls today; whether `@better-effect/schema` models an encode direction is Q-C08-11.

---
<!-- file: api/packages/effect/SchemaIssue.md -->

# packages/effect/SchemaIssue → better-effect

Upstream purpose: The structured error model of upstream schema parsing: a tree of issue kinds (invalid type, invalid value, missing or unexpected key, composite, pointer, any-of, one-of, forbidden, filter, encoding), plus formatters that render the tree as text or as Standard Schema issues.

Module disposition: standard → the flat Standard Schema `issues` array (`{ message, path }`), carried by `@better-effect/schema` `ParseError`

Package fate: see package summary

## Exports (37)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `isIssue` | function | `standard` | `typeof x === "object" && x !== null && typeof (x as { message?: unknown }).message === "string"` | Standard Schema issue shape: `{ message: string; path?: ReadonlyArray<PropertyKey \| { key: PropertyKey }> }` |
| `hasInput` | function | `not-needed` | Nothing to check; Standard Schema issues do not carry the input (a good default for secrets). Keep the input yourself: `{ input, issues }` |  |
| `Leaf` | type | `standard` | `StandardSchemaV1.Issue` | Every issue is a leaf: the array is flat |
| `Issue` | type | `standard` | `StandardSchemaV1.Issue` from `@standard-schema/spec` |  |
| `Filter` | interface | `standard` | A Standard Schema issue: `{ message, path }`; `v.check((x) => ok(x), "message")` | A failed check |
| `Filter` | const | `not-needed` | Nothing to construct; the validator produces issues. In a custom check: `v.check((x) => ok(x), "message")` | A failed check |
| `Encoding` | interface | `open` | Q-C08-11 (encode direction): would encode failures use the same `ParseError`? Today: a mapper that can fail returns `Result` or is an op with its own `Tagged` error | Encode direction undecided |
| `Encoding` | const | `open` | Q-C08-11. Today: `return fail(new EncodeFailed({ field }))` in the op that maps to the wire format | Encode direction undecided |
| `Pointer` | interface | `standard` | A Standard Schema issue: `{ message, path }`; the location is `issue.path`, e.g. `["address", "city"]` | Path wrapper → the `path` array |
| `Pointer` | const | `not-needed` | Nothing to construct; the validator produces issues. In a custom check: the location is `issue.path`, e.g. `["address", "city"]` | Path wrapper → the `path` array |
| `MissingKey` | interface | `standard` | A Standard Schema issue: `{ message, path }`; `{ message: "Required", path: ["email"] }` | Missing key → an issue at that key's path |
| `MissingKey` | const | `not-needed` | Nothing to construct; the validator produces issues. In a custom check: `{ message: "Required", path: ["email"] }` | Missing key → an issue at that key's path |
| `UnexpectedKey` | interface | `standard` | A Standard Schema issue: `{ message, path }`; `v.strictObject({ … })` reports unknown keys | Unknown key → strict object schemas |
| `UnexpectedKey` | const | `not-needed` | Nothing to construct; the validator produces issues. In a custom check: `v.strictObject({ … })` reports unknown keys | Unknown key → strict object schemas |
| `Composite` | interface | `standard` | A Standard Schema issue: `{ message, path }`; several entries in the flat `issues` array | No nesting: one array |
| `Composite` | const | `not-needed` | Nothing to construct; the validator produces issues. In a custom check: several entries in the flat `issues` array | No nesting: one array |
| `InvalidType` | interface | `standard` | A Standard Schema issue: `{ message, path }`; `{ message: "Expected string, received number", path }` | Wrong type |
| `InvalidType` | const | `not-needed` | Nothing to construct; the validator produces issues. In a custom check: `{ message: "Expected string, received number", path }` | Wrong type |
| `InvalidValue` | interface | `standard` | A Standard Schema issue: `{ message, path }`; `{ message: "Too small: expected >= 1", path }` | Right type, wrong value |
| `InvalidValue` | const | `not-needed` | Nothing to construct; the validator produces issues. In a custom check: `{ message: "Too small: expected >= 1", path }` | Right type, wrong value |
| `makeCompositeAtKey` | function | `not-needed` | Nothing to construct; nested failures already carry their full `path` |  |
| `Forbidden` | interface | `standard` | A Standard Schema issue: `{ message, path }`; `v.never()` for a field that must not appear | Forbidden operation |
| `Forbidden` | const | `not-needed` | Nothing to construct; the validator produces issues. In a custom check: `v.never()` for a field that must not appear | Forbidden operation |
| `AnyOf` | interface | `standard` | A Standard Schema issue: `{ message, path }`; a union reports the issues of its branches (flattened, or under the validator's own `errors` field) | No branch matched |
| `AnyOf` | const | `not-needed` | Nothing to construct; the validator produces issues. In a custom check: a union reports the issues of its branches (flattened, or under the validator's own `errors` field) | No branch matched |
| `OneOf` | interface | `standard` | A Standard Schema issue: `{ message, path }`; `v.union([...])` or a refinement counting matches | More than one branch matched |
| `OneOf` | const | `not-needed` | Nothing to construct; the validator produces issues. In a custom check: `v.union([...])` or a refinement counting matches | More than one branch matched |
| `makeSingle` | function | `standard` | `ctx.addIssue({ code: "custom", message: "must be even", path: ["count"] })` inside a validator check |  |
| `normalizeFilterOutput` | function | `not-needed` | Nothing to write; a check returns `boolean` (or adds issues through `ctx`) | Internal |
| `Formatter` | interface | `platform` | `type Format = (issues: ReadonlyArray<StandardSchemaV1.Issue>) => string` | A function type |
| `LeafHook` | type | `standard` | Per-check messages: `v.pipe(v.string(), v.minLength(3, "at least 3 characters"))`, or the validator's error map / locale |  |
| `defaultLeafHook` | const | `standard` | The validator's default messages |  |
| `CheckHook` | type | `standard` | Per-check messages: `.regex(/^\d+$/, "digits only")` |  |
| `defaultCheckHook` | const | `standard` | Nothing to install: the validator's default messages; replace them with `v.setGlobalMessage((issue) => …)` | R-B: concrete replacement added (thin target). |
| `makeFormatterStandardSchemaV1` | function | `not-needed` | Nothing to convert; `ParseError.issues` already is the Standard Schema shape |  |
| `makeFormatterDefault` | function | `platform` | `issues.map((i) => (i.path?.length ? i.path.map((p) => (typeof p === "object" ? p.key : p)).join(".") + ": " : "") + i.message).join("\n")` |  |
| `defaultFormatter` | const | `platform` | `String(parseError)`: `ParseError` formats its issues as `path: message` lines in `message` | Detail for `@better-effect/schema`: the error's `message` should be this rendering |

## You already have this

A typed taxonomy of ways data can be wrong, then a formatter to flatten it back into messages with paths. The standard starts at "messages with paths".

**The concept is gone; write this instead** (`not-needed`, 14)

- `SchemaIssue.hasInput` → Nothing to check; Standard Schema issues do not carry the input (a good default for secrets). Keep the input yourself: `{ input, issues }`
- `SchemaIssue.Filter` (const) → Nothing to construct; the validator produces issues. In a custom check: `v.check((x) => ok(x), "message")`
- `SchemaIssue.Pointer` (const) → Nothing to construct; the validator produces issues. In a custom check: the location is `issue.path`, e.g. `["address", "city"]`
- `SchemaIssue.MissingKey` (const) → Nothing to construct; the validator produces issues. In a custom check: `{ message: "Required", path: ["email"] }`
- `SchemaIssue.UnexpectedKey` (const) → Nothing to construct; the validator produces issues. In a custom check: `v.strictObject({ … })` reports unknown keys
- `SchemaIssue.Composite` (const) → Nothing to construct; the validator produces issues. In a custom check: several entries in the flat `issues` array
- `SchemaIssue.InvalidType` (const) → Nothing to construct; the validator produces issues. In a custom check: `{ message: "Expected string, received number", path }`
- `SchemaIssue.InvalidValue` (const) → Nothing to construct; the validator produces issues. In a custom check: `{ message: "Too small: expected >= 1", path }`
- `SchemaIssue.makeCompositeAtKey` → Nothing to construct; nested failures already carry their full `path`
- `SchemaIssue.Forbidden` (const) → Nothing to construct; the validator produces issues. In a custom check: `v.never()` for a field that must not appear
- `SchemaIssue.AnyOf` (const) → Nothing to construct; the validator produces issues. In a custom check: a union reports the issues of its branches (flattened, or under the validator's own `errors` field)
- `SchemaIssue.OneOf` (const) → Nothing to construct; the validator produces issues. In a custom check: `v.union([...])` or a refinement counting matches
- `SchemaIssue.normalizeFilterOutput` → Nothing to write; a check returns `boolean` (or adds issues through `ctx`)
- `SchemaIssue.makeFormatterStandardSchemaV1` → Nothing to convert; `ParseError.issues` already is the Standard Schema shape

**The platform already does it** (`platform`, 3)

- `SchemaIssue.Formatter` → `type Format = (issues: ReadonlyArray<StandardSchemaV1.Issue>) => string`
- `SchemaIssue.makeFormatterDefault` → `issues.map((i) => (i.path?.length ? i.path.map((p) => (typeof p === "object" ? p.key : p)).join(".") + ": " : "") + i.message).join("\n")`
- `SchemaIssue.defaultFormatter` → `String(parseError)`: `ParseError` formats its issues as `path: message` lines in `message`

**An open standard covers it** (`standard`, 18)

- `SchemaIssue.isIssue` → `typeof x === "object" && x !== null && typeof (x as { message?: unknown }).message === "string"`
- `SchemaIssue.Leaf` → `StandardSchemaV1.Issue`
- `SchemaIssue.Issue` → `StandardSchemaV1.Issue` from `@standard-schema/spec`
- `SchemaIssue.Filter` (interface) → A Standard Schema issue: `{ message, path }`; `v.check((x) => ok(x), "message")`
- `SchemaIssue.Pointer` (interface) → A Standard Schema issue: `{ message, path }`; the location is `issue.path`, e.g. `["address", "city"]`
- `SchemaIssue.MissingKey` (interface) → A Standard Schema issue: `{ message, path }`; `{ message: "Required", path: ["email"] }`
- `SchemaIssue.UnexpectedKey` (interface) → A Standard Schema issue: `{ message, path }`; `v.strictObject({ … })` reports unknown keys
- `SchemaIssue.Composite` (interface) → A Standard Schema issue: `{ message, path }`; several entries in the flat `issues` array
- `SchemaIssue.InvalidType` (interface) → A Standard Schema issue: `{ message, path }`; `{ message: "Expected string, received number", path }`
- `SchemaIssue.InvalidValue` (interface) → A Standard Schema issue: `{ message, path }`; `{ message: "Too small: expected >= 1", path }`
- `SchemaIssue.Forbidden` (interface) → A Standard Schema issue: `{ message, path }`; `v.never()` for a field that must not appear
- `SchemaIssue.AnyOf` (interface) → A Standard Schema issue: `{ message, path }`; a union reports the issues of its branches (flattened, or under the validator's own `errors` field)
- `SchemaIssue.OneOf` (interface) → A Standard Schema issue: `{ message, path }`; `v.union([...])` or a refinement counting matches
- `SchemaIssue.makeSingle` → `ctx.addIssue({ code: "custom", message: "must be even", path: ["count"] })` inside a validator check
- `SchemaIssue.LeafHook` → Per-check messages: `v.pipe(v.string(), v.minLength(3, "at least 3 characters"))`, or the validator's error map / locale
- `SchemaIssue.defaultLeafHook` → The validator's default messages
- `SchemaIssue.CheckHook` → Per-check messages: `.regex(/^\d+$/, "digits only")`
- `SchemaIssue.defaultCheckHook` → Nothing to install: the validator's default messages; replace them with `v.setGlobalMessage((issue) => …)`

## Use these instead

An issue tree with eleven node kinds, and a formatter whose target format is the standard one. Start at the standard one.

- [@standard-schema/spec](https://www.npmjs.com/package/@standard-schema/spec): the `StandardSchemaV1.Issue` type. Fits because: the only issue shape `@better-effect/schema` exposes; types only, MIT.
- [@standard-schema/utils](https://www.npmjs.com/package/@standard-schema/utils): `getDotPath(issue)` and a generic `SchemaError`. Fits because: small helpers for rendering issue paths; validator-neutral, MIT.
- [zod](https://www.npmjs.com/package/zod): `z.prettifyError`, `z.treeifyError`, `z.flattenError` for richer rendering. Fits because: when you want a tree or per-field map and already use that validator, MIT.

## Notes and gaps

- `ParseError` in `@better-effect/schema` is a `Tagged` error with `issues: ReadonlyArray<StandardSchemaV1.Issue>`. That is the whole model: a message and an optional path per issue.
- What the upstream issue kinds distinguish (missing key vs wrong type vs failed check) survives as the message text and, with some validators, an extra `code` field on their own issue objects. Code that needs to branch on kinds should use the validator's native error (`safeParse`) rather than the portable one.
- Rendering for an HTTP 400 is one line: `error.issues.map((i) => ({ path: i.path?.map((p) => (typeof p === "object" ? p.key : p)).join("."), message: i.message }))`.
- Formatter hooks (custom leaf and check messages) are validator configuration: per-check messages (`.min(3, "too short")`) or the validator's locale / error-map setting.

---
<!-- file: api/packages/effect/SchemaParser.md -->

# packages/effect/SchemaParser → better-effect

Upstream purpose: The execution side of upstream schemas: compiles a schema into decode and encode functions in every result style (effect, promise, exit, option, result, sync), plus type guards, assertions and the low-level parser entry points.

Module disposition: package → `@better-effect/schema` `decode(schema)` → `(input: unknown) => Op<A, ParseError>`; `run` from `@better-effect/core` choose the result style

Package fate: see package summary

## Exports (36)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `makeEffect` | function | `package` | `await use(decode(User)(input))` | Constructing a value through its schema is decoding it |
| `makeOption` | function | `package` | `const r = await run(decode(User)(input), {}); const user = r.kind === 'ok' ? r.value : undefined;` | No Option |
| `make` | function | `standard` | `const user = v.parse(User, input)` | The validator's throwing parse |
| `is` | function | `standard` | `v.safeParse(User, x).success`; validator-neutral: `!("issues" in (await User["~standard"].validate(x)))` |  |
| `_is` | function | `not-needed` | Nothing to write; internal variant of `is` |  |
| `_issue` | function | `not-needed` | Nothing to write; internal: issues come back from `validate` |  |
| `asserts` | function | `standard` | `const user = v.parse(User, x)` (throws on invalid input, returns the typed value) |  |
| `decodeUnknownEffect` | function | `package` | `await use(decode(User)(input))` | `@better-effect/schema` |
| `decodeEffect` | const | `package` | `await use(decode(User)(input))` | Same function; input is `unknown` at boundaries |
| `decodeUnknownPromise` | function | `package` | `unwrap(await run(decode(User)(input), {}))` | Rejects with `ParseError` |
| `decodePromise` | function | `package` | `unwrap(await run(decode(User)(input), {}))` | Same |
| `decodeUnknownExit` | function | `package` | `const r = await run(decode(User)(input), {})` | `Result<User, ParseError>`; no Exit |
| `decodeExit` | const | `package` | `const r = await run(decode(User)(input), {})` | Same |
| `decodeUnknownOption` | function | `package` | `const r = await run(decode(User)(input), {}); const user = r.kind === 'ok' ? r.value : undefined;` | No Option |
| `decodeOption` | const | `package` | `const r = await run(decode(User)(input), {}); const user = r.kind === 'ok' ? r.value : undefined;` | Same |
| `decodeUnknownResult` | function | `standard` | `const r = await User["~standard"].validate(input)` (`{ value }` or `{ issues }`) | The raw Standard Schema result |
| `decodeResult` | const | `standard` | `const r = await User["~standard"].validate(input)` | Same |
| `decodeUnknownSync` | function | `standard` | `const user = v.parse(User, input)` | Validator's own sync parse |
| `decodeSync` | const | `standard` | `const user = v.parse(User, input)` | Same |
| `encodeUnknownEffect` | function | `open` | Q-C08-11 (encode direction). Today: `const wire = toWire(user)` | Encode direction undecided |
| `encodeEffect` | const | `open` | Q-C08-11 (encode direction). Today: `const wire = toWire(user)` | Encode direction undecided |
| `encodeUnknownPromise` | const | `open` | Q-C08-11 (encode direction). Today: `const wire = await UserCodec.encode(user)` | Encode direction undecided |
| `encodePromise` | const | `open` | Q-C08-11 (encode direction). Today: `const wire = await UserCodec.encode(user)` | Encode direction undecided |
| `encodeUnknownExit` | function | `open` | Q-C08-11 (encode direction). Today: `const wire = UserCodec.encode(user)` | Encode direction undecided |
| `encodeExit` | const | `open` | Q-C08-11 (encode direction). Today: `const wire = UserCodec.encode(user)` | Encode direction undecided |
| `encodeUnknownOption` | function | `open` | Q-C08-11 (encode direction). Today: `const wire = UserCodec.encode(user);` | Encode direction undecided |
| `encodeOption` | const | `open` | Q-C08-11 (encode direction). Today: `const wire = UserCodec.encode(user);` | Encode direction undecided |
| `encodeUnknownResult` | function | `open` | Q-C08-11 (encode direction). Today: `const wire = UserCodec.encode(user)` | Encode direction undecided |
| `encodeResult` | const | `open` | Q-C08-11 (encode direction). Today: `const wire = UserCodec.encode(user)` | Encode direction undecided |
| `encodeUnknownSync` | function | `open` | Q-C08-11 (encode direction). Today: `const wire = UserCodec.encode(user)` | Encode direction undecided |
| `encodeSync` | const | `open` | Q-C08-11 (encode direction). Today: `const wire = UserCodec.encode(user)` | Encode direction undecided |
| `run` | function | `standard` | `await schema["~standard"].validate(input)` | The one low-level entry point |
| `asOption` | function | `platform` | `(x) => { const r = parse(x); return r.kind === 'ok' ? r.value : undefined; }` | No Option |
| `makeClassSync` | function | `not-needed` | `const user: User = v.parse(User, { id, name })`, or a typed literal `{ id, name } satisfies User` | No class construction |
| `Parser` | interface | `package` | `(input: unknown) => Op<A, ParseError>`: the return type of `decode(schema)` |  |
| `Compiler` | interface | `not-needed` | Nothing to write; `decode` calls `validate`, there is no compile step to plug into | Validator-internal |

## You already have this

One decision ("is this data valid?") offered in six return types and two directions. An `Op` already converts to all of them.

**The concept is gone; write this instead** (`not-needed`, 4)

- `SchemaParser._is` → Nothing to write; internal variant of `is`
- `SchemaParser._issue` → Nothing to write; internal: issues come back from `validate`
- `SchemaParser.makeClassSync` → `const user: User = v.parse(User, { id, name })`, or a typed literal `{ id, name } satisfies User`
- `SchemaParser.Compiler` → Nothing to write; `decode` calls `validate`, there is no compile step to plug into

**The platform already does it** (`platform`, 1)

- `SchemaParser.asOption` → `(x) => { const r = parse(x); return r.kind === 'ok' ? r.value : undefined; }`

**An open standard covers it** (`standard`, 8)

- `SchemaParser.make` → `const user = v.parse(User, input)`
- `SchemaParser.is` → `v.safeParse(User, x).success`; validator-neutral: `!("issues" in (await User["~standard"].validate(x)))`
- `SchemaParser.asserts` → `const user = v.parse(User, x)` (throws on invalid input, returns the typed value)
- `SchemaParser.decodeUnknownResult` → `const r = await User["~standard"].validate(input)` (`{ value }` or `{ issues }`)
- `SchemaParser.decodeResult` → `const r = await User["~standard"].validate(input)`
- `SchemaParser.decodeUnknownSync` → `const user = v.parse(User, input)`
- `SchemaParser.decodeSync` → `const user = v.parse(User, input)`
- `SchemaParser.run` → `await schema["~standard"].validate(input)`

## Notes and gaps

- One function replaces the decode matrix. `decode(schema)(input)` is an `Op`; the caller picks the style: `await use(…)` inside an op, `await run(…, {})` for a `Result`, `unwrap(await run(…, {}))` for a throwing promise.
- Synchronous use (module top level, config constants) goes to the validator directly: `v.parse(User, input)`, or `schema["~standard"].validate(input)` when staying validator-neutral. Standard Schema allows `validate` to return a promise, so a portable sync path does not exist; `decode` always awaits.
- All `encode*` rows are `open` under the existing Q-C08-11 (does `@better-effect/schema` define an encode direction?). Today: a plain mapper (`toWire(user)`) or the validator's codec API.
- No Exit and no Option: those styles are a `Result` and `value | undefined`.

---
<!-- file: api/packages/effect/SchemaRepresentation.md -->

# packages/effect/SchemaRepresentation → better-effect

Upstream purpose: A serialisable description of upstream schemas: a JSON-friendly node tree with references and documents, conversion from schemas to that tree and to JSON Schema, conversion back (from the tree or from JSON Schema) through a registry of "revivers" for every built-in check and type, and code generation helpers.

Module disposition: not-needed → JSON Schema as the one portable representation: emit with the validator (`toJsonSchema(schema)`) or the Standard JSON Schema interface; validate against received JSON Schema with a JSON Schema validator

Package fate: see package summary

## Exports (147)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `RepresentationAnnotation` | interface | `standard` | JSON Schema annotations: `"title"`, `"description"`, `"examples"`, `"default"`; in code `v.metadata({ title, description })` |  |
| `CheckRepresentationAnnotation` | interface | `standard` | The JSON Schema keyword of the check (`"minLength"`, `"pattern"`, …) plus `"description"` |  |
| `ToJsonSchema` | namespace | `standard` | Types of the emitter: `Parameters<typeof toJsonSchema>[1]` for options, `JSONSchema7` (or the emitter's type) for the result | Namespace of emitter types |
| `Generation` | namespace | `tooling` | Build-time generators over JSON Schema or OpenAPI (types: `FromSchema<typeof doc>`); `@better-effect/cli` is the only code-writing tool better-effect ships | Code generation is tooling (see Codegen) |
| `Declaration` | interface | `not-needed` | The JSON Schema fragment `{ "type": "string", "format": "date-time" }` | JSON Schema is the portable representation |
| `Suspend` | interface | `not-needed` | The JSON Schema fragment `{ "$ref": "#/$defs/Node" }` | JSON Schema is the portable representation |
| `Reference` | interface | `not-needed` | The JSON Schema fragment `{ "$ref": "#/$defs/User" }` | JSON Schema is the portable representation |
| `Null` | interface | `not-needed` | The JSON Schema fragment `{ "type": "null" }` | JSON Schema is the portable representation |
| `Undefined` | interface | `not-needed` | No JSON Schema form (not a JSON value); keep it in code: `v.undefined()` | JSON Schema is the portable representation |
| `Void` | interface | `not-needed` | No JSON Schema form (not a JSON value); keep it in code: `v.void()` | JSON Schema is the portable representation |
| `Never` | interface | `not-needed` | The JSON Schema fragment `{ "not": {} }` | JSON Schema is the portable representation |
| `Unknown` | interface | `not-needed` | The JSON Schema fragment `{}` | JSON Schema is the portable representation |
| `Any` | interface | `not-needed` | The JSON Schema fragment `{}` | JSON Schema is the portable representation |
| `String` | interface | `not-needed` | The JSON Schema fragment `{ "type": "string" }` | JSON Schema is the portable representation |
| `Number` | interface | `not-needed` | The JSON Schema fragment `{ "type": "number" }` | JSON Schema is the portable representation |
| `Boolean` | interface | `not-needed` | The JSON Schema fragment `{ "type": "boolean" }` | JSON Schema is the portable representation |
| `BigInt` | interface | `not-needed` | No JSON Schema form (not a JSON value); keep it in code: `v.bigint()` | JSON Schema is the portable representation |
| `Symbol` | interface | `not-needed` | No JSON Schema form (not a JSON value); keep it in code: `v.symbol()` | JSON Schema is the portable representation |
| `Literal` | interface | `not-needed` | The JSON Schema fragment `{ "const": "active" }` | JSON Schema is the portable representation |
| `UniqueSymbol` | interface | `not-needed` | No JSON Schema form (not a JSON value); keep it in code: `v.custom<typeof marker>((x) => x === marker)` | JSON Schema is the portable representation |
| `ObjectKeyword` | interface | `not-needed` | The JSON Schema fragment `{ "type": "object" }` | JSON Schema is the portable representation |
| `Enum` | interface | `not-needed` | The JSON Schema fragment `{ "enum": ["a", "b"] }` | JSON Schema is the portable representation |
| `TemplateLiteral` | interface | `not-needed` | The JSON Schema fragment `{ "type": "string", "pattern": "^id_\\d+$" }` | JSON Schema is the portable representation |
| `Element` | interface | `not-needed` | The JSON Schema fragment `{ "prefixItems": [{ "type": "string" }] }` | JSON Schema is the portable representation |
| `Arrays` | interface | `not-needed` | The JSON Schema fragment `{ "type": "array", "items": { "type": "string" } }` | JSON Schema is the portable representation |
| `PropertySignature` | interface | `not-needed` | The JSON Schema fragment `{ "properties": { "id": { "type": "string" } }, "required": ["id"] }` | JSON Schema is the portable representation |
| `IndexSignature` | interface | `not-needed` | The JSON Schema fragment `{ "additionalProperties": { "type": "number" } }` | JSON Schema is the portable representation |
| `Objects` | interface | `not-needed` | The JSON Schema fragment `{ "type": "object", "properties": { … }, "required": [ … ] }` | JSON Schema is the portable representation |
| `Union` | interface | `not-needed` | The JSON Schema fragment `{ "anyOf": [ … ] }` | JSON Schema is the portable representation |
| `Representation` | type | `not-needed` | `JSONSchema7` from `@types/json-schema` (or the validator's JSON Schema type) | The node union → JSON Schema's type |
| `Check` | type | `not-needed` | A JSON Schema validation keyword: `{ "minLength": 3 }`, `{ "pattern": "…" }` |  |
| `Filter` | interface | `not-needed` | The JSON Schema fragment `{ "minLength": 3 }` | JSON Schema is the portable representation |
| `FilterGroup` | interface | `not-needed` | The JSON Schema fragment `{ "minLength": 3, "pattern": "^[a-z]+$" }` | JSON Schema is the portable representation |
| `References` | interface | `not-needed` | The JSON Schema fragment `{ "$defs": { "User": { … } } }` | JSON Schema is the portable representation |
| `Document` | interface | `not-needed` | The JSON Schema fragment `{ "$schema": "https://json-schema.org/draft/2020-12/schema", "$defs": { … }, … }` | JSON Schema is the portable representation |
| `MultiDocument` | interface | `not-needed` | The JSON Schema fragment `{ "$defs": { "User": { … }, "Team": { … } } }` | JSON Schema is the portable representation |
| `DeclarationReviver` | interface | `not-needed` | Nothing to register; a custom type is `v.custom<Money>((x) => x instanceof Money)` in code | No reviver registry: a schema is not rebuilt from a private serialised form |
| `FilterReviver` | interface | `not-needed` | Nothing to register; a check is `v.check(fn, message)` in code | No reviver registry: a schema is not rebuilt from a private serialised form |
| `FilterGroupReviver` | interface | `not-needed` | Nothing to register; chain checks in code: `.min(3).regex(re)` | No reviver registry: a schema is not rebuilt from a private serialised form |
| `CheckReviver` | type | `not-needed` | Nothing to register; `v.check(fn)` | No reviver registry: a schema is not rebuilt from a private serialised form |
| `Reviver` | type | `not-needed` | Nothing to register; with a JSON Schema at run time: `const validate = ajv.compile(doc)` | No reviver registry: a schema is not rebuilt from a private serialised form |
| `AnyReviver` | type | `not-needed` | Nothing to register; `ajv.compile(doc)` understands every standard keyword | No reviver registry: a schema is not rebuilt from a private serialised form |
| `makeReviverDeclaration` | const | `not-needed` | `v.custom<Money>((x) => x instanceof Money)` | No reviver registry: a schema is not rebuilt from a private serialised form |
| `makeReviverFilter` | const | `not-needed` | `v.pipe(v.string(), v.check((s) => isIban(s), "invalid IBAN"))`; for JSON Schema consumers add a custom keyword: `ajv.addFormat("iban", isIban)` | No reviver registry: a schema is not rebuilt from a private serialised form |
| `makeReviverFilterGroup` | const | `not-needed` | `v.pipe(v.string(), v.minLength(15), v.maxLength(34), v.check(isIban))` | No reviver registry: a schema is not rebuilt from a private serialised form |
| `isTrimmedReviver` | const | `not-needed` | No JSON Schema keyword; keep the check in code: `v.pipe(v.string(), v.check((s) => s === s.trim()))` | No reviver registry: a schema is not rebuilt from a private serialised form |
| `isPatternReviver` | const | `not-needed` | JSON Schema carries it as `{ "pattern": "^[a-z]+$" }`; in code: `v.pipe(v.string(), v.regex(new RegExp(node.pattern)))` | No reviver registry: a schema is not rebuilt from a private serialised form |
| `isStringFiniteReviver` | const | `not-needed` | JSON Schema carries it as `{ "pattern": "^-?\\d+(\\.\\d+)?$" }`; in code: `v.pipe(v.string(), v.check((s) => Number.isFinite(Number(s))))` | No reviver registry: a schema is not rebuilt from a private serialised form |
| `isStringBigIntReviver` | const | `not-needed` | JSON Schema carries it as `{ "pattern": "^-?\\d+$" }`; in code: `v.pipe(v.string(), v.regex(/^-?\d+$/))` | No reviver registry: a schema is not rebuilt from a private serialised form |
| `isStringSymbolReviver` | const | `not-needed` | No JSON Schema keyword; keep the check in code: `v.pipe(v.string(), v.regex(/^Symbol\((.*)\)$/))` | No reviver registry: a schema is not rebuilt from a private serialised form |
| `isUUIDReviver` | const | `not-needed` | JSON Schema carries it as `{ "format": "uuid" }`; in code: `v.uuid()` | No reviver registry: a schema is not rebuilt from a private serialised form |
| `isGUIDReviver` | const | `not-needed` | JSON Schema carries it as `{ "format": "uuid" }`; in code: `v.pipe(v.string(), v.uuid())` | No reviver registry: a schema is not rebuilt from a private serialised form |
| `isULIDReviver` | const | `not-needed` | JSON Schema carries it as `{ "pattern": "^[0-7][0-9A-HJKMNP-TV-Z]{25}$" }`; in code: `v.ulid()` | No reviver registry: a schema is not rebuilt from a private serialised form |
| `isAsciiReviver` | const | `not-needed` | JSON Schema carries it as `{ "pattern": "^[\\x00-\\x7F]*$" }`; in code: `v.pipe(v.string(), v.regex(/^[\x00-\x7F]*$/))` | No reviver registry: a schema is not rebuilt from a private serialised form |
| `isBase64Reviver` | const | `not-needed` | JSON Schema carries it as `{ "contentEncoding": "base64" }`; in code: `v.base64()` | No reviver registry: a schema is not rebuilt from a private serialised form |
| `isBase64UrlReviver` | const | `not-needed` | JSON Schema carries it as `{ "contentEncoding": "base64url" }`; in code: `v.pipe(v.string(), v.regex(/^[A-Za-z0-9_-]*={0,2}$/))` | No reviver registry: a schema is not rebuilt from a private serialised form |
| `isStartingWithReviver` | const | `not-needed` | JSON Schema carries it as `{ "pattern": "^sk_" }`; in code: `v.pipe(v.string(), v.startsWith("sk_"))` | No reviver registry: a schema is not rebuilt from a private serialised form |
| `isEndingWithReviver` | const | `not-needed` | JSON Schema carries it as `{ "pattern": "\\.json$" }`; in code: `v.pipe(v.string(), v.endsWith(".json"))` | No reviver registry: a schema is not rebuilt from a private serialised form |
| `isIncludingReviver` | const | `not-needed` | JSON Schema carries it as `{ "pattern": "@" }`; in code: `v.pipe(v.string(), v.includes("@"))` | No reviver registry: a schema is not rebuilt from a private serialised form |
| `isUppercasedReviver` | const | `not-needed` | No JSON Schema keyword; keep the check in code: `v.pipe(v.string(), v.check((s) => s === s.toUpperCase(), 'must be upper case'))` | No reviver registry: a schema is not rebuilt from a private serialised form |
| `isLowercasedReviver` | const | `not-needed` | No JSON Schema keyword; keep the check in code: `v.pipe(v.string(), v.check((s) => s === s.toLowerCase(), 'must be lower case'))` | No reviver registry: a schema is not rebuilt from a private serialised form |
| `isCapitalizedReviver` | const | `not-needed` | No JSON Schema keyword; keep the check in code: `v.pipe(v.string(), v.check((s) => s[0] === s[0]?.toUpperCase()))` | No reviver registry: a schema is not rebuilt from a private serialised form |
| `isUncapitalizedReviver` | const | `not-needed` | No JSON Schema keyword; keep the check in code: `v.pipe(v.string(), v.check((s) => s[0] === s[0]?.toLowerCase()))` | No reviver registry: a schema is not rebuilt from a private serialised form |
| `isFiniteReviver` | const | `not-needed` | JSON Schema carries it as `{ "type": "number" }`; in code: `v.pipe(v.number(), v.finite())` | No reviver registry: a schema is not rebuilt from a private serialised form |
| `isGreaterThanReviver` | const | `not-needed` | JSON Schema carries it as `{ "exclusiveMinimum": 0 }`; in code: `v.pipe(v.number(), v.gtValue(node.exclusiveMinimum))` | No reviver registry: a schema is not rebuilt from a private serialised form |
| `isGreaterThanOrEqualToReviver` | const | `not-needed` | JSON Schema carries it as `{ "minimum": 0 }`; in code: `v.pipe(v.number(), v.minValue(node.minimum))` | No reviver registry: a schema is not rebuilt from a private serialised form |
| `isLessThanReviver` | const | `not-needed` | JSON Schema carries it as `{ "exclusiveMaximum": 100 }`; in code: `v.pipe(v.number(), v.ltValue(node.exclusiveMaximum))` | No reviver registry: a schema is not rebuilt from a private serialised form |
| `isLessThanOrEqualToReviver` | const | `not-needed` | JSON Schema carries it as `{ "maximum": 100 }`; in code: `v.pipe(v.number(), v.maxValue(node.maximum))` | No reviver registry: a schema is not rebuilt from a private serialised form |
| `isBetweenReviver` | const | `not-needed` | JSON Schema carries it as `{ "minimum": 1, "maximum": 100 }`; in code: `v.pipe(v.number(), v.minValue(node.minimum), v.maxValue(node.maximum))` | No reviver registry: a schema is not rebuilt from a private serialised form |
| `isMultipleOfReviver` | const | `not-needed` | JSON Schema carries it as `{ "multipleOf": 5 }`; in code: `v.pipe(v.number(), v.multipleOf(node.multipleOf))` | No reviver registry: a schema is not rebuilt from a private serialised form |
| `isIntReviver` | const | `not-needed` | JSON Schema carries it as `{ "type": "integer" }`; in code: `v.pipe(v.number(), v.integer())` | No reviver registry: a schema is not rebuilt from a private serialised form |
| `isMinLengthReviver` | const | `not-needed` | JSON Schema carries it as `{ "minLength": 3 }`; in code: `v.pipe(v.string(), v.minLength(node.minLength))` | No reviver registry: a schema is not rebuilt from a private serialised form |
| `isMaxLengthReviver` | const | `not-needed` | JSON Schema carries it as `{ "maxLength": 64 }`; in code: `v.pipe(v.string(), v.maxLength(node.maxLength))` | No reviver registry: a schema is not rebuilt from a private serialised form |
| `isBetweenLengthReviver` | const | `not-needed` | JSON Schema carries it as `{ "minLength": 3, "maxLength": 64 }`; in code: `v.pipe(v.string(), v.minLength(node.minLength), v.maxLength(node.maxLength))` | No reviver registry: a schema is not rebuilt from a private serialised form |
| `isMinCodePointsReviver` | const | `not-needed` | JSON Schema carries it as `{ "minLength": 3 }`; in code: `v.pipe(v.string(), v.check((s) => [...s].length >= 3))` | No reviver registry: a schema is not rebuilt from a private serialised form |
| `isMaxCodePointsReviver` | const | `not-needed` | JSON Schema carries it as `{ "maxLength": 64 }`; in code: `v.pipe(v.string(), v.check((s) => [...s].length <= 64))` | No reviver registry: a schema is not rebuilt from a private serialised form |
| `isBetweenCodePointsReviver` | const | `not-needed` | JSON Schema carries it as `{ "minLength": 3, "maxLength": 64 }`; in code: `v.pipe(v.string(), v.check((s) => { const n = [...s].length; return n >= 3 && n <= 64; }))` | No reviver registry: a schema is not rebuilt from a private serialised form |
| `isMinSizeReviver` | const | `not-needed` | JSON Schema carries it as `{ "minItems": 1 }`; in code: `v.pipe(v.set(item), v.minSize(1))` | No reviver registry: a schema is not rebuilt from a private serialised form |
| `isMaxSizeReviver` | const | `not-needed` | JSON Schema carries it as `{ "maxItems": 10 }`; in code: `v.pipe(v.set(item), v.maxSize(10))` | No reviver registry: a schema is not rebuilt from a private serialised form |
| `isBetweenSizeReviver` | const | `not-needed` | JSON Schema carries it as `{ "minItems": 1, "maxItems": 10 }`; in code: `v.pipe(v.set(item), v.minSize(1), v.maxSize(10))` | No reviver registry: a schema is not rebuilt from a private serialised form |
| `isMinPropertiesReviver` | const | `not-needed` | JSON Schema carries it as `{ "minProperties": 1 }`; in code: `v.pipe(v.record(v.string(), value), v.check((o) => Object.keys(o).length >= 1))` | No reviver registry: a schema is not rebuilt from a private serialised form |
| `isMaxPropertiesReviver` | const | `not-needed` | JSON Schema carries it as `{ "maxProperties": 20 }`; in code: `v.pipe(v.record(v.string(), value), v.check((o) => Object.keys(o).length <= 20))` | No reviver registry: a schema is not rebuilt from a private serialised form |
| `isBetweenPropertiesReviver` | const | `not-needed` | JSON Schema carries it as `{ "minProperties": 1, "maxProperties": 20 }`; in code: `v.pipe(v.record(v.string(), value), v.check((o) => { const n = Object.keys(o).length; return n >= 1 && n <= 20; }))` | No reviver registry: a schema is not rebuilt from a private serialised form |
| `isPropertyNamesReviver` | const | `not-needed` | JSON Schema carries it as `{ "propertyNames": { "pattern": "^[a-z_]+$" } }`; in code: `v.record(v.pipe(v.string(), v.regex(/^[a-z_]+$/)), value)` | No reviver registry: a schema is not rebuilt from a private serialised form |
| `isUniqueReviver` | const | `not-needed` | JSON Schema carries it as `{ "uniqueItems": true }`; in code: `v.pipe(v.array(item), v.check((xs) => new Set(xs).size === xs.length))` | No reviver registry: a schema is not rebuilt from a private serialised form |
| `isUniqueKeyReviver` | const | `not-needed` | No JSON Schema keyword; keep the check in code: `v.pipe(v.array(item), v.check((xs) => new Set(xs.map((x) => x.id)).size === xs.length))` | No reviver registry: a schema is not rebuilt from a private serialised form |
| `OptionReviver` | const | `not-needed` | `inner.optional()` | No Option. No reviver registry: a schema is not rebuilt from a private serialised form |
| `ResultReviver` | const | `not-needed` | `v.variant("ok", [v.object({ ok: v.literal(true), value }), v.object({ ok: v.literal(false), error })])` | Wire shape of `Result`. No reviver registry: a schema is not rebuilt from a private serialised form |
| `RedactedReviver` | const | `package` | `v.pipe(v.string(), v.transform((s) => redacted(s)))` | Existing `@better-effect/config` `redacted` proposal. No reviver registry: a schema is not rebuilt from a private serialised form R-B: consumer of the accepted `@better-effect/config` `redacted`/`reveal` proposal → `package` (same rule as `http/Headers#redact`, `http/UrlParams#redact`); the defining rows in `effect/Redacted` stay `new-in-be` until G2 lists them. |
| `CauseReasonReviver` | const | `not-needed` | `v.variant("name", [NotFoundWire, ForbiddenWire])` | No Cause. No reviver registry: a schema is not rebuilt from a private serialised form |
| `CauseReviver` | const | `not-needed` | `v.variant("name", [NotFoundWire, ForbiddenWire])` | No Cause. No reviver registry: a schema is not rebuilt from a private serialised form |
| `ErrorInstanceReviver` | const | `not-needed` | `v.pipe(v.object({ name: v.string(), message: v.string() }), v.transform((e) => Object.assign(new Error(e.message), { name: e.name })))` | An `Error` cannot be a JSON value; send name and message. No reviver registry: a schema is not rebuilt from a private serialised form |
| `ExitReviver` | const | `not-needed` | `v.variant("ok", [v.object({ ok: v.literal(true), value }), v.object({ ok: v.literal(false), error })])` | No Exit. No reviver registry: a schema is not rebuilt from a private serialised form |
| `ReadonlyMapReviver` | const | `not-needed` | `v.pipe(v.array(v.tuple([key, value])), v.transform((es) => new Map(es)))` | Maps travel as entry arrays. No reviver registry: a schema is not rebuilt from a private serialised form |
| `GraphReviver` | const | `out-of-scope` | `v.object({ nodes: v.array(node), edges: v.array(v.tuple([v.number(), v.number()])) })` | No graph type. No reviver registry: a schema is not rebuilt from a private serialised form |
| `HashMapReviver` | const | `not-needed` | `v.pipe(v.array(v.tuple([key, value])), v.transform((es) => new Map(es)))` | No HashMap. No reviver registry: a schema is not rebuilt from a private serialised form |
| `ReadonlySetReviver` | const | `not-needed` | `v.pipe(v.array(item), v.transform((xs) => new Set(xs)))` | Sets travel as arrays. No reviver registry: a schema is not rebuilt from a private serialised form |
| `HashSetReviver` | const | `not-needed` | `v.pipe(v.array(item), v.transform((xs) => new Set(xs)))` | No HashSet. No reviver registry: a schema is not rebuilt from a private serialised form |
| `ChunkReviver` | const | `not-needed` | `v.array(item)` | No Chunk. No reviver registry: a schema is not rebuilt from a private serialised form |
| `RegExpReviver` | const | `not-needed` | `v.pipe(v.object({ source: v.string(), flags: v.string() }), v.transform((r) => new RegExp(r.source, r.flags)))` | No reviver registry: a schema is not rebuilt from a private serialised form |
| `URLReviver` | const | `not-needed` | `v.pipe(v.string(), v.url(), v.transform((s) => new URL(s)))` | JSON Schema: `"format": "uri"`. No reviver registry: a schema is not rebuilt from a private serialised form |
| `DateReviver` | const | `not-needed` | `v.pipe(v.string(), v.isoTimestamp(), v.transform((s) => new Date(s)))` | JSON Schema: `"format": "date-time"`. No reviver registry: a schema is not rebuilt from a private serialised form |
| `DurationReviver` | const | `not-needed` | `v.pipe(v.number(), v.minValue(0))` | Milliseconds; ISO form: `"format": "duration"`. No reviver registry: a schema is not rebuilt from a private serialised form |
| `ByteSizeReviver` | const | `not-needed` | `v.pipe(v.number(), v.integer(), v.minValue(0))` | Bytes as a number. No reviver registry: a schema is not rebuilt from a private serialised form |
| `BigDecimalReviver` | const | `out-of-scope` | `v.pipe(v.string(), v.regex(/^-?\d+(\.\d+)?$/))` | Decimal library on top. No reviver registry: a schema is not rebuilt from a private serialised form |
| `SemVerReviver` | const | `out-of-scope` | `v.pipe(v.string(), v.check((s) => semver.valid(s) !== null))` | Semver library. No reviver registry: a schema is not rebuilt from a private serialised form |
| `SemVerRangeReviver` | const | `out-of-scope` | `v.pipe(v.string(), v.check((s) => semver.validRange(s) !== null))` | Semver library. No reviver registry: a schema is not rebuilt from a private serialised form |
| `RationalReviver` | const | `out-of-scope` | `v.pipe(v.string(), v.regex(/^-?\d+\/\d+$/))` | No rational type. No reviver registry: a schema is not rebuilt from a private serialised form |
| `FileReviver` | const | `not-needed` | `v.file()` | Not a JSON value; multipart only. No reviver registry: a schema is not rebuilt from a private serialised form |
| `FormDataReviver` | const | `not-needed` | `v.instance(FormData)` | Not a JSON value. No reviver registry: a schema is not rebuilt from a private serialised form |
| `URLSearchParamsReviver` | const | `not-needed` | `v.pipe(v.string(), v.transform((s) => new URLSearchParams(s)))` | No reviver registry: a schema is not rebuilt from a private serialised form |
| `Uint8ArrayReviver` | const | `not-needed` | `v.pipe(v.string(), v.base64(), v.transform((s) => Uint8Array.fromBase64(s)))` | JSON Schema: `"contentEncoding": "base64"`. No reviver registry: a schema is not rebuilt from a private serialised form Node 24 (C-02; floor is Node ≥ 24, DL-36): `new Uint8Array(Buffer.from(s, 'base64'))`. |
| `DateTimeUtcReviver` | const | `not-needed` | `v.pipe(v.string(), v.isoTimestamp(), v.transform((s) => Temporal.Instant.from(s)))` | Application code; without Temporal use `new Date(s)`. No reviver registry: a schema is not rebuilt from a private serialised form |
| `TimeZoneOffsetReviver` | const | `not-needed` | `v.pipe(v.number(), v.integer())` | No reviver registry: a schema is not rebuilt from a private serialised form |
| `TimeZoneNamedReviver` | const | `not-needed` | `v.pipe(v.string(), v.check((z) => Intl.supportedValuesOf("timeZone").includes(z)))` | No reviver registry: a schema is not rebuilt from a private serialised form |
| `TimeZoneReviver` | const | `not-needed` | `v.string()` | IANA name or offset. No reviver registry: a schema is not rebuilt from a private serialised form |
| `DateTimeZonedReviver` | const | `not-needed` | `v.pipe(v.string(), v.transform((s) => Temporal.ZonedDateTime.from(s)))` | Application code. No reviver registry: a schema is not rebuilt from a private serialised form Node 24 (C-02; floor is Node ≥ 24, DL-36): no native `Temporal`; use ms numbers and `Date`, or opt in to `temporal-polyfill`. |
| `isGreaterThanDateReviver` | const | `not-needed` | No JSON Schema keyword; keep the check in code: `v.pipe(v.date(), v.check((d) => d > after))` | No reviver registry: a schema is not rebuilt from a private serialised form |
| `isGreaterThanOrEqualToDateReviver` | const | `not-needed` | No JSON Schema keyword; keep the check in code: `v.pipe(v.date(), v.minValue(from))` | No reviver registry: a schema is not rebuilt from a private serialised form |
| `isLessThanDateReviver` | const | `not-needed` | No JSON Schema keyword; keep the check in code: `v.pipe(v.date(), v.check((d) => d < before))` | No reviver registry: a schema is not rebuilt from a private serialised form |
| `isLessThanOrEqualToDateReviver` | const | `not-needed` | No JSON Schema keyword; keep the check in code: `v.pipe(v.date(), v.maxValue(to))` | No reviver registry: a schema is not rebuilt from a private serialised form |
| `isBetweenDateReviver` | const | `not-needed` | No JSON Schema keyword; keep the check in code: `v.pipe(v.date(), v.minValue(from), v.maxValue(to))` | No reviver registry: a schema is not rebuilt from a private serialised form |
| `isGreaterThanBigIntReviver` | const | `not-needed` | No JSON Schema keyword; keep the check in code: `v.pipe(v.bigint(), v.gtValue(0n))` | No reviver registry: a schema is not rebuilt from a private serialised form |
| `isGreaterThanOrEqualToBigIntReviver` | const | `not-needed` | No JSON Schema keyword; keep the check in code: `v.pipe(v.bigint(), v.minValue(0n))` | No reviver registry: a schema is not rebuilt from a private serialised form |
| `isLessThanBigIntReviver` | const | `not-needed` | No JSON Schema keyword; keep the check in code: `v.pipe(v.bigint(), v.ltValue(100n))` | No reviver registry: a schema is not rebuilt from a private serialised form |
| `isLessThanOrEqualToBigIntReviver` | const | `not-needed` | No JSON Schema keyword; keep the check in code: `v.pipe(v.bigint(), v.maxValue(100n))` | No reviver registry: a schema is not rebuilt from a private serialised form |
| `isBetweenBigIntReviver` | const | `not-needed` | No JSON Schema keyword; keep the check in code: `v.pipe(v.bigint(), v.minValue(1n), v.maxValue(100n))` | No reviver registry: a schema is not rebuilt from a private serialised form |
| `JsonReviver` | const | `not-needed` | `v.pipe(v.string(), v.parseJson())` | No reviver registry: a schema is not rebuilt from a private serialised form |
| `MutableJsonReviver` | const | `not-needed` | `v.pipe(v.string(), v.parseJson())` | No reviver registry: a schema is not rebuilt from a private serialised form |
| `FromJsonSchemaOptions` | interface | `standard` | Options of the importer you use: `new Ajv({ strict: true })` (valibot has no JSON Schema importer) |  |
| `Code` | interface | `tooling` | A generated source string: output of your generator, written with `fs.writeFile` | Tooling |
| `ReferencePolicyInput` | interface | `standard` | Emitter option for `$ref` handling, e.g. `toJsonSchema(User, { reused: "ref" })` |  |
| `ReferencePolicy` | type | `standard` | `"inline" \| "ref"` in the emitter's options (`reused`, `cycles`) |  |
| `ToRepresentationOptions` | interface | `standard` | Emitter options: `toJsonSchema(User, { target: "draft-2020-12", io: "input" })` |  |
| `toRepresentation` | function | `standard` | `toJsonSchema(User)` |  |
| `toRepresentations` | function | `standard` | `[User, Team].map((s) => toJsonSchema(s))` |  |
| `toMultiDocument` | function | `standard` | `toJsonSchemaDefs({ User, Team })` (every registered schema under shared `$defs`) | Or build `{ $defs: { User: …, Team: … } }` by hand |
| `toJsonSchemaDocument` | function | `standard` | `toJsonSchema(User, { target: "draft-2020-12" })` | Or the Standard JSON Schema interface (Q-C11-08) |
| `toJsonSchemaMultiDocument` | function | `standard` | `toJsonSchemaDefs({ User, Team }, { target: "draft-2020-12" })` |  |
| `toJson` | function | `platform` | `JSON.stringify(toJsonSchema(User))` |  |
| `toJsonMultiDocument` | function | `platform` | `JSON.stringify(toJsonSchemaDefs({ User, Team }))` |  |
| `fromJson` | function | `standard` | `const validate = ajv.compile(JSON.parse(text))` | Validate against the document instead of rebuilding a schema |
| `fromJsonMultiDocument` | function | `standard` | `const ajv = new Ajv(); ajv.addSchema(JSON.parse(text)); const validate = ajv.getSchema("#/$defs/User")` |  |
| `fromRepresentation` | function | `standard` | `const validate = ajv.compile(doc)`; as an op: `op<{ errors: ParseError }>('name')(async ({ fail }) => (validate(input) ? (input as User) : fail(toParseError(validate.errors))))` |  |
| `fromRepresentations` | function | `standard` | `docs.map((d) => ajv.compile(d))` |  |
| `fromJsonSchemaDocument` | function | `standard` | `ajv.compile(doc)` (valibot has no JSON Schema importer) |  |
| `fromJsonSchemaMultiDocument` | function | `standard` | `ajv.addSchema(doc)` then `ajv.getSchema("#/$defs/User")` |  |

## You already have this

A private interchange format for schemas, with converters to and from the public one. Skipping the private one saves 147 exports.

**The concept is gone; write this instead** (`not-needed`, 119)

- `SchemaRepresentation.Declaration` → The JSON Schema fragment `{ "type": "string", "format": "date-time" }`
- `SchemaRepresentation.Suspend` → The JSON Schema fragment `{ "$ref": "#/$defs/Node" }`
- `SchemaRepresentation.Reference` → The JSON Schema fragment `{ "$ref": "#/$defs/User" }`
- `SchemaRepresentation.Null` → The JSON Schema fragment `{ "type": "null" }`
- `SchemaRepresentation.Undefined` → No JSON Schema form (not a JSON value); keep it in code: `v.undefined()`
- `SchemaRepresentation.Void` → No JSON Schema form (not a JSON value); keep it in code: `v.void()`
- `SchemaRepresentation.Never` → The JSON Schema fragment `{ "not": {} }`
- `SchemaRepresentation.Unknown` → The JSON Schema fragment `{}`
- `SchemaRepresentation.Any` → The JSON Schema fragment `{}`
- `SchemaRepresentation.String` → The JSON Schema fragment `{ "type": "string" }`
- `SchemaRepresentation.Number` → The JSON Schema fragment `{ "type": "number" }`
- `SchemaRepresentation.Boolean` → The JSON Schema fragment `{ "type": "boolean" }`
- `SchemaRepresentation.BigInt` → No JSON Schema form (not a JSON value); keep it in code: `v.bigint()`
- `SchemaRepresentation.Symbol` → No JSON Schema form (not a JSON value); keep it in code: `v.symbol()`
- `SchemaRepresentation.Literal` → The JSON Schema fragment `{ "const": "active" }`
- `SchemaRepresentation.UniqueSymbol` → No JSON Schema form (not a JSON value); keep it in code: `v.custom<typeof marker>((x) => x === marker)`
- `SchemaRepresentation.ObjectKeyword` → The JSON Schema fragment `{ "type": "object" }`
- `SchemaRepresentation.Enum` → The JSON Schema fragment `{ "enum": ["a", "b"] }`
- `SchemaRepresentation.TemplateLiteral` → The JSON Schema fragment `{ "type": "string", "pattern": "^id_\\d+$" }`
- `SchemaRepresentation.Element` → The JSON Schema fragment `{ "prefixItems": [{ "type": "string" }] }`
- `SchemaRepresentation.Arrays` → The JSON Schema fragment `{ "type": "array", "items": { "type": "string" } }`
- `SchemaRepresentation.PropertySignature` → The JSON Schema fragment `{ "properties": { "id": { "type": "string" } }, "required": ["id"] }`
- `SchemaRepresentation.IndexSignature` → The JSON Schema fragment `{ "additionalProperties": { "type": "number" } }`
- `SchemaRepresentation.Objects` → The JSON Schema fragment `{ "type": "object", "properties": { … }, "required": [ … ] }`
- `SchemaRepresentation.Union` → The JSON Schema fragment `{ "anyOf": [ … ] }`
- `SchemaRepresentation.Representation` → `JSONSchema7` from `@types/json-schema` (or the validator's JSON Schema type)
- `SchemaRepresentation.Check` → A JSON Schema validation keyword: `{ "minLength": 3 }`, `{ "pattern": "…" }`
- `SchemaRepresentation.Filter` → The JSON Schema fragment `{ "minLength": 3 }`
- `SchemaRepresentation.FilterGroup` → The JSON Schema fragment `{ "minLength": 3, "pattern": "^[a-z]+$" }`
- `SchemaRepresentation.References` → The JSON Schema fragment `{ "$defs": { "User": { … } } }`
- `SchemaRepresentation.Document` → The JSON Schema fragment `{ "$schema": "https://json-schema.org/draft/2020-12/schema", "$defs": { … }, … }`
- `SchemaRepresentation.MultiDocument` → The JSON Schema fragment `{ "$defs": { "User": { … }, "Team": { … } } }`
- `SchemaRepresentation.DeclarationReviver` → Nothing to register; a custom type is `v.custom<Money>((x) => x instanceof Money)` in code
- `SchemaRepresentation.FilterReviver` → Nothing to register; a check is `v.check(fn, message)` in code
- `SchemaRepresentation.FilterGroupReviver` → Nothing to register; chain checks in code: `.min(3).regex(re)`
- `SchemaRepresentation.CheckReviver` → Nothing to register; `v.check(fn)`
- `SchemaRepresentation.Reviver` → Nothing to register; with a JSON Schema at run time: `const validate = ajv.compile(doc)`
- `SchemaRepresentation.AnyReviver` → Nothing to register; `ajv.compile(doc)` understands every standard keyword
- `SchemaRepresentation.makeReviverDeclaration` → `v.custom<Money>((x) => x instanceof Money)`
- `SchemaRepresentation.makeReviverFilter` → `v.pipe(v.string(), v.check((s) => isIban(s), "invalid IBAN"))`; for JSON Schema consumers add a custom keyword: `ajv.addFormat("iban", isIban)`
- `SchemaRepresentation.makeReviverFilterGroup` → `v.pipe(v.string(), v.minLength(15), v.maxLength(34), v.check(isIban))`
- `SchemaRepresentation.isTrimmedReviver` → No JSON Schema keyword; keep the check in code: `v.pipe(v.string(), v.check((s) => s === s.trim()))`
- `SchemaRepresentation.isPatternReviver` → JSON Schema carries it as `{ "pattern": "^[a-z]+$" }`; in code: `v.pipe(v.string(), v.regex(new RegExp(node.pattern)))`
- `SchemaRepresentation.isStringFiniteReviver` → JSON Schema carries it as `{ "pattern": "^-?\\d+(\\.\\d+)?$" }`; in code: `v.pipe(v.string(), v.check((s) => Number.isFinite(Number(s))))`
- `SchemaRepresentation.isStringBigIntReviver` → JSON Schema carries it as `{ "pattern": "^-?\\d+$" }`; in code: `v.pipe(v.string(), v.regex(/^-?\d+$/))`
- `SchemaRepresentation.isStringSymbolReviver` → No JSON Schema keyword; keep the check in code: `v.pipe(v.string(), v.regex(/^Symbol\((.*)\)$/))`
- `SchemaRepresentation.isUUIDReviver` → JSON Schema carries it as `{ "format": "uuid" }`; in code: `v.uuid()`
- `SchemaRepresentation.isGUIDReviver` → JSON Schema carries it as `{ "format": "uuid" }`; in code: `v.pipe(v.string(), v.uuid())`
- `SchemaRepresentation.isULIDReviver` → JSON Schema carries it as `{ "pattern": "^[0-7][0-9A-HJKMNP-TV-Z]{25}$" }`; in code: `v.ulid()`
- `SchemaRepresentation.isAsciiReviver` → JSON Schema carries it as `{ "pattern": "^[\\x00-\\x7F]*$" }`; in code: `v.pipe(v.string(), v.regex(/^[\x00-\x7F]*$/))`
- `SchemaRepresentation.isBase64Reviver` → JSON Schema carries it as `{ "contentEncoding": "base64" }`; in code: `v.base64()`
- `SchemaRepresentation.isBase64UrlReviver` → JSON Schema carries it as `{ "contentEncoding": "base64url" }`; in code: `v.pipe(v.string(), v.regex(/^[A-Za-z0-9_-]*={0,2}$/))`
- `SchemaRepresentation.isStartingWithReviver` → JSON Schema carries it as `{ "pattern": "^sk_" }`; in code: `v.pipe(v.string(), v.startsWith("sk_"))`
- `SchemaRepresentation.isEndingWithReviver` → JSON Schema carries it as `{ "pattern": "\\.json$" }`; in code: `v.pipe(v.string(), v.endsWith(".json"))`
- `SchemaRepresentation.isIncludingReviver` → JSON Schema carries it as `{ "pattern": "@" }`; in code: `v.pipe(v.string(), v.includes("@"))`
- `SchemaRepresentation.isUppercasedReviver` → No JSON Schema keyword; keep the check in code: `v.pipe(v.string(), v.check((s) => s === s.toUpperCase(), 'must be upper case'))`
- `SchemaRepresentation.isLowercasedReviver` → No JSON Schema keyword; keep the check in code: `v.pipe(v.string(), v.check((s) => s === s.toLowerCase(), 'must be lower case'))`
- `SchemaRepresentation.isCapitalizedReviver` → No JSON Schema keyword; keep the check in code: `v.pipe(v.string(), v.check((s) => s[0] === s[0]?.toUpperCase()))`
- `SchemaRepresentation.isUncapitalizedReviver` → No JSON Schema keyword; keep the check in code: `v.pipe(v.string(), v.check((s) => s[0] === s[0]?.toLowerCase()))`
- `SchemaRepresentation.isFiniteReviver` → JSON Schema carries it as `{ "type": "number" }`; in code: `v.pipe(v.number(), v.finite())`
- `SchemaRepresentation.isGreaterThanReviver` → JSON Schema carries it as `{ "exclusiveMinimum": 0 }`; in code: `v.pipe(v.number(), v.gtValue(node.exclusiveMinimum))`
- `SchemaRepresentation.isGreaterThanOrEqualToReviver` → JSON Schema carries it as `{ "minimum": 0 }`; in code: `v.pipe(v.number(), v.minValue(node.minimum))`
- `SchemaRepresentation.isLessThanReviver` → JSON Schema carries it as `{ "exclusiveMaximum": 100 }`; in code: `v.pipe(v.number(), v.ltValue(node.exclusiveMaximum))`
- `SchemaRepresentation.isLessThanOrEqualToReviver` → JSON Schema carries it as `{ "maximum": 100 }`; in code: `v.pipe(v.number(), v.maxValue(node.maximum))`
- `SchemaRepresentation.isBetweenReviver` → JSON Schema carries it as `{ "minimum": 1, "maximum": 100 }`; in code: `v.pipe(v.number(), v.minValue(node.minimum), v.maxValue(node.maximum))`
- `SchemaRepresentation.isMultipleOfReviver` → JSON Schema carries it as `{ "multipleOf": 5 }`; in code: `v.pipe(v.number(), v.multipleOf(node.multipleOf))`
- `SchemaRepresentation.isIntReviver` → JSON Schema carries it as `{ "type": "integer" }`; in code: `v.pipe(v.number(), v.integer())`
- `SchemaRepresentation.isMinLengthReviver` → JSON Schema carries it as `{ "minLength": 3 }`; in code: `v.pipe(v.string(), v.minLength(node.minLength))`
- `SchemaRepresentation.isMaxLengthReviver` → JSON Schema carries it as `{ "maxLength": 64 }`; in code: `v.pipe(v.string(), v.maxLength(node.maxLength))`
- `SchemaRepresentation.isBetweenLengthReviver` → JSON Schema carries it as `{ "minLength": 3, "maxLength": 64 }`; in code: `v.pipe(v.string(), v.minLength(node.minLength), v.maxLength(node.maxLength))`
- `SchemaRepresentation.isMinCodePointsReviver` → JSON Schema carries it as `{ "minLength": 3 }`; in code: `v.pipe(v.string(), v.check((s) => [...s].length >= 3))`
- `SchemaRepresentation.isMaxCodePointsReviver` → JSON Schema carries it as `{ "maxLength": 64 }`; in code: `v.pipe(v.string(), v.check((s) => [...s].length <= 64))`
- `SchemaRepresentation.isBetweenCodePointsReviver` → JSON Schema carries it as `{ "minLength": 3, "maxLength": 64 }`; in code: `v.pipe(v.string(), v.check((s) => { const n = [...s].length; return n >= 3 && n <= 64; }))`
- `SchemaRepresentation.isMinSizeReviver` → JSON Schema carries it as `{ "minItems": 1 }`; in code: `v.pipe(v.set(item), v.minSize(1))`
- `SchemaRepresentation.isMaxSizeReviver` → JSON Schema carries it as `{ "maxItems": 10 }`; in code: `v.pipe(v.set(item), v.maxSize(10))`
- `SchemaRepresentation.isBetweenSizeReviver` → JSON Schema carries it as `{ "minItems": 1, "maxItems": 10 }`; in code: `v.pipe(v.set(item), v.minSize(1), v.maxSize(10))`
- `SchemaRepresentation.isMinPropertiesReviver` → JSON Schema carries it as `{ "minProperties": 1 }`; in code: `v.pipe(v.record(v.string(), value), v.check((o) => Object.keys(o).length >= 1))`
- `SchemaRepresentation.isMaxPropertiesReviver` → JSON Schema carries it as `{ "maxProperties": 20 }`; in code: `v.pipe(v.record(v.string(), value), v.check((o) => Object.keys(o).length <= 20))`
- `SchemaRepresentation.isBetweenPropertiesReviver` → JSON Schema carries it as `{ "minProperties": 1, "maxProperties": 20 }`; in code: `v.pipe(v.record(v.string(), value), v.check((o) => { const n = Object.keys(o).length; return n >= 1 && n <= 20; }))`
- `SchemaRepresentation.isPropertyNamesReviver` → JSON Schema carries it as `{ "propertyNames": { "pattern": "^[a-z_]+$" } }`; in code: `v.record(v.pipe(v.string(), v.regex(/^[a-z_]+$/)), value)`
- `SchemaRepresentation.isUniqueReviver` → JSON Schema carries it as `{ "uniqueItems": true }`; in code: `v.pipe(v.array(item), v.check((xs) => new Set(xs).size === xs.length))`
- `SchemaRepresentation.isUniqueKeyReviver` → No JSON Schema keyword; keep the check in code: `v.pipe(v.array(item), v.check((xs) => new Set(xs.map((x) => x.id)).size === xs.length))`
- `SchemaRepresentation.OptionReviver` → `inner.optional()`
- `SchemaRepresentation.ResultReviver` → `v.variant("ok", [v.object({ ok: v.literal(true), value }), v.object({ ok: v.literal(false), error })])`
- `SchemaRepresentation.CauseReasonReviver` → `v.variant("name", [NotFoundWire, ForbiddenWire])`
- `SchemaRepresentation.CauseReviver` → `v.variant("name", [NotFoundWire, ForbiddenWire])`
- `SchemaRepresentation.ErrorInstanceReviver` → `v.pipe(v.object({ name: v.string(), message: v.string() }), v.transform((e) => Object.assign(new Error(e.message), { name: e.name })))`
- `SchemaRepresentation.ExitReviver` → `v.variant("ok", [v.object({ ok: v.literal(true), value }), v.object({ ok: v.literal(false), error })])`
- `SchemaRepresentation.ReadonlyMapReviver` → `v.pipe(v.array(v.tuple([key, value])), v.transform((es) => new Map(es)))`
- `SchemaRepresentation.HashMapReviver` → `v.pipe(v.array(v.tuple([key, value])), v.transform((es) => new Map(es)))`
- `SchemaRepresentation.ReadonlySetReviver` → `v.pipe(v.array(item), v.transform((xs) => new Set(xs)))`
- `SchemaRepresentation.HashSetReviver` → `v.pipe(v.array(item), v.transform((xs) => new Set(xs)))`
- `SchemaRepresentation.ChunkReviver` → `v.array(item)`
- `SchemaRepresentation.RegExpReviver` → `v.pipe(v.object({ source: v.string(), flags: v.string() }), v.transform((r) => new RegExp(r.source, r.flags)))`
- `SchemaRepresentation.URLReviver` → `v.pipe(v.string(), v.url(), v.transform((s) => new URL(s)))`
- `SchemaRepresentation.DateReviver` → `v.pipe(v.string(), v.isoTimestamp(), v.transform((s) => new Date(s)))`
- `SchemaRepresentation.DurationReviver` → `v.pipe(v.number(), v.minValue(0))`
- `SchemaRepresentation.ByteSizeReviver` → `v.pipe(v.number(), v.integer(), v.minValue(0))`
- `SchemaRepresentation.FileReviver` → `v.file()`
- `SchemaRepresentation.FormDataReviver` → `v.instance(FormData)`
- `SchemaRepresentation.URLSearchParamsReviver` → `v.pipe(v.string(), v.transform((s) => new URLSearchParams(s)))`
- `SchemaRepresentation.Uint8ArrayReviver` → `v.pipe(v.string(), v.base64(), v.transform((s) => Uint8Array.fromBase64(s)))` (Node 24 (C-02; floor is Node ≥ 24, DL-36): `new Uint8Array(Buffer.from(s, 'base64'))`)
- `SchemaRepresentation.DateTimeUtcReviver` → `v.pipe(v.string(), v.isoTimestamp(), v.transform((s) => Temporal.Instant.from(s)))` (Node 24 (C-02; floor is Node ≥ 24, DL-36): no native `Temporal`; use ms numbers and `Date`, or opt in to `temporal-polyfill`)
- `SchemaRepresentation.TimeZoneOffsetReviver` → `v.pipe(v.number(), v.integer())`
- `SchemaRepresentation.TimeZoneNamedReviver` → `v.pipe(v.string(), v.check((z) => Intl.supportedValuesOf("timeZone").includes(z)))`
- `SchemaRepresentation.TimeZoneReviver` → `v.string()`
- `SchemaRepresentation.DateTimeZonedReviver` → `v.pipe(v.string(), v.transform((s) => Temporal.ZonedDateTime.from(s)))` (Node 24 (C-02; floor is Node ≥ 24, DL-36): no native `Temporal`; use ms numbers and `Date`, or opt in to `temporal-polyfill`)
- `SchemaRepresentation.isGreaterThanDateReviver` → No JSON Schema keyword; keep the check in code: `v.pipe(v.date(), v.check((d) => d > after))`
- `SchemaRepresentation.isGreaterThanOrEqualToDateReviver` → No JSON Schema keyword; keep the check in code: `v.pipe(v.date(), v.minValue(from))`
- `SchemaRepresentation.isLessThanDateReviver` → No JSON Schema keyword; keep the check in code: `v.pipe(v.date(), v.check((d) => d < before))`
- `SchemaRepresentation.isLessThanOrEqualToDateReviver` → No JSON Schema keyword; keep the check in code: `v.pipe(v.date(), v.maxValue(to))`
- `SchemaRepresentation.isBetweenDateReviver` → No JSON Schema keyword; keep the check in code: `v.pipe(v.date(), v.minValue(from), v.maxValue(to))`
- `SchemaRepresentation.isGreaterThanBigIntReviver` → No JSON Schema keyword; keep the check in code: `v.pipe(v.bigint(), v.gtValue(0n))`
- `SchemaRepresentation.isGreaterThanOrEqualToBigIntReviver` → No JSON Schema keyword; keep the check in code: `v.pipe(v.bigint(), v.minValue(0n))`
- `SchemaRepresentation.isLessThanBigIntReviver` → No JSON Schema keyword; keep the check in code: `v.pipe(v.bigint(), v.ltValue(100n))`
- `SchemaRepresentation.isLessThanOrEqualToBigIntReviver` → No JSON Schema keyword; keep the check in code: `v.pipe(v.bigint(), v.maxValue(100n))`
- `SchemaRepresentation.isBetweenBigIntReviver` → No JSON Schema keyword; keep the check in code: `v.pipe(v.bigint(), v.minValue(1n), v.maxValue(100n))`
- `SchemaRepresentation.JsonReviver` → `v.pipe(v.string(), v.parseJson())`
- `SchemaRepresentation.MutableJsonReviver` → `v.pipe(v.string(), v.parseJson())`

**The platform already does it** (`platform`, 2)

- `SchemaRepresentation.toJson` → `JSON.stringify(toJsonSchema(User))`
- `SchemaRepresentation.toJsonMultiDocument` → `JSON.stringify(toJsonSchemaDefs({ User, Team }))`

**An open standard covers it** (`standard`, 18)

- `SchemaRepresentation.RepresentationAnnotation` → JSON Schema annotations: `"title"`, `"description"`, `"examples"`, `"default"`; in code `v.metadata({ title, description })`
- `SchemaRepresentation.CheckRepresentationAnnotation` → The JSON Schema keyword of the check (`"minLength"`, `"pattern"`, …) plus `"description"`
- `SchemaRepresentation.ToJsonSchema` → Types of the emitter: `Parameters<typeof toJsonSchema>[1]` for options, `JSONSchema7` (or the emitter's type) for the result
- `SchemaRepresentation.FromJsonSchemaOptions` → Options of the importer you use: `new Ajv({ strict: true })` (valibot has no JSON Schema importer)
- `SchemaRepresentation.ReferencePolicyInput` → Emitter option for `$ref` handling, e.g. `toJsonSchema(User, { reused: "ref" })`
- `SchemaRepresentation.ReferencePolicy` → `"inline" | "ref"` in the emitter's options (`reused`, `cycles`)
- `SchemaRepresentation.ToRepresentationOptions` → Emitter options: `toJsonSchema(User, { target: "draft-2020-12", io: "input" })`
- `SchemaRepresentation.toRepresentation` → `toJsonSchema(User)`
- `SchemaRepresentation.toRepresentations` → `[User, Team].map((s) => toJsonSchema(s))`
- `SchemaRepresentation.toMultiDocument` → `toJsonSchemaDefs({ User, Team })` (every registered schema under shared `$defs`)
- `SchemaRepresentation.toJsonSchemaDocument` → `toJsonSchema(User, { target: "draft-2020-12" })`
- `SchemaRepresentation.toJsonSchemaMultiDocument` → `toJsonSchemaDefs({ User, Team }, { target: "draft-2020-12" })`
- `SchemaRepresentation.fromJson` → `const validate = ajv.compile(JSON.parse(text))`
- `SchemaRepresentation.fromJsonMultiDocument` → `const ajv = new Ajv(); ajv.addSchema(JSON.parse(text)); const validate = ajv.getSchema("#/$defs/User")`
- `SchemaRepresentation.fromRepresentation` → `const validate = ajv.compile(doc)`; as an op: `op<{ errors: ParseError }>('name')(async ({ fail }) => (validate(input) ? (input as User) : fail(toParseError(validate.errors))))`
- `SchemaRepresentation.fromRepresentations` → `docs.map((d) => ajv.compile(d))`
- `SchemaRepresentation.fromJsonSchemaDocument` → `ajv.compile(doc)` (valibot has no JSON Schema importer)
- `SchemaRepresentation.fromJsonSchemaMultiDocument` → `ajv.addSchema(doc)` then `ajv.getSchema("#/$defs/User")`

**Not a better-effect job; use this** (`out-of-scope`, 5)

- `SchemaRepresentation.GraphReviver` → `v.object({ nodes: v.array(node), edges: v.array(v.tuple([v.number(), v.number()])) })`
- `SchemaRepresentation.BigDecimalReviver` → `v.pipe(v.string(), v.regex(/^-?\d+(\.\d+)?$/))`
- `SchemaRepresentation.SemVerReviver` → `v.pipe(v.string(), v.check((s) => semver.valid(s) !== null))`
- `SchemaRepresentation.SemVerRangeReviver` → `v.pipe(v.string(), v.check((s) => semver.validRange(s) !== null))`
- `SchemaRepresentation.RationalReviver` → `v.pipe(v.string(), v.regex(/^-?\d+\/\d+$/))`

**Tooling** (`tooling`, 2)

- `SchemaRepresentation.Generation` → Build-time generators over JSON Schema or OpenAPI (types: `FromSchema<typeof doc>`); `@better-effect/cli` is the only code-writing tool better-effect ships
- `SchemaRepresentation.Code` → A generated source string: output of your generator, written with `fs.writeFile`

## Use these instead

A bespoke schema-of-schemas plus ninety revivers to bring it back to life. JSON Schema is already written down, versioned and supported by everything.

- [zod](https://www.npmjs.com/package/zod): `toJSONSchema(schema)` and (experimental) `fromJSONSchema(doc)`. Fits because: both directions inside a Standard Schema validator; plain JSON in and out, MIT.
- [ajv](https://www.npmjs.com/package/ajv): validate data directly against a JSON Schema document received at run time. Fits because: no schema reconstruction needed; wrap `ajv.compile(doc)` as a Standard Schema or call it in an op, MIT.
- [json-schema-to-ts](https://www.npmjs.com/package/json-schema-to-ts): infer TypeScript types from a JSON Schema literal (`FromSchema<typeof doc>`). Fits because: types only, zero runtime; covers the code-generation use without a generator, MIT.

## Notes and gaps

- better-effect has no schema language, so it has no private representation of one. Wherever upstream moves a schema between processes or tools, the answer is a JSON Schema document.
- Out: `toJsonSchema(User, { target: "draft-2020-12" })` from the validator, or `User["~standard"].jsonSchema.input(…)` through the Standard JSON Schema interface (Q-C11-08 asks whether `@better-effect/schema` wraps that).
- In: when a JSON Schema arrives at run time (tool definitions, plugin manifests), validate against it with a JSON Schema validator instead of reviving it into another schema library. When it arrives at build time, generate or infer types from it.
- Reviver rows show the JSON Schema keyword that carries the same information and the validator call that expresses it in code. Checks with no JSON Schema keyword (dates, bigints, trimmed strings) simply stay in code; a consumer that needs them must share the code, not a document.
- Code generation from schemas (`Generation` namespace) is tooling, not a runtime library: see the Codegen module.

---
<!-- file: api/packages/effect/SchemaTransformation.md -->

# packages/effect/SchemaTransformation → better-effect

Upstream purpose: Two-way transformations for upstream schemas: a transformation pairs a decode getter with an encode getter, and a middleware wraps the whole parse. Includes constructors, composition and a catalogue of ready-made pairs (string to number, bigint, date, duration, URL, bytes; Option conversions; JSON, form data and URL params; time zones and date-times).

Module disposition: not-needed → the validator's `v.transform(fn)` / `v.pipe(S, schema)` for the decode direction, `recover` / `mapError` on the decode op for middleware; the encode half follows Q-C08-11

Package fate: see package summary

## Exports (52)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Middleware` | interface | `core` | A function from op to op: `(parse: Op<A, ParseError>) => Op<A, E2>` | Wrap the decode op |
| `Middleware` | const | `core` | `recover(decode(User)(input), { ParseError: () => guestUser })` | Core combinators on the decode op |
| `Transformation` | interface | `open` | Q-C08-11 (encode direction). Today: `type Pair<W, A> = { decode: (w: W) => A; encode: (a: A) => W }` or the validator's codec type | Two-way pair undecided |
| `Transformation` | const | `open` | Q-C08-11. Today: `{ schema: v.pipe(v.string(), v.transform(Number)), encode: String }` | Two-way pair undecided |
| `composeTransformation` | const | `open` | Q-C08-11. Today: `{ decode: (w) => b.decode(a.decode(w)), encode: (x) => a.encode(b.encode(x)) }` | Two-way pair undecided |
| `isTransformation` | function | `open` | Q-C08-11. Today: `typeof p?.decode === "function" && typeof p?.encode === "function"` | Two-way pair undecided |
| `makeTransformation` | const | `open` | Q-C08-11. Today: `{ schema: v.pipe(wire, v.transform(decode)), encode }` | Two-way pair undecided |
| `transformEffect` | function | `not-needed` | `const dto = await use(decode(Dto)(input)); const user = await use(loadUser(dto.id));` | No effects inside schemas: decode, then an op |
| `transform` | function | `standard` | `v.pipe(v.string(), v.transform((s) => s.length))` |  |
| `transformOptional` | function | `standard` | `v.pipe(v.optional(v.string()), v.transform((s) => s ?? "n/a"))` |  |
| `trim` | function | `standard` | `v.pipe(v.string(), v.trim())` |  |
| `snakeToCamel` | function | `standard` | `v.pipe(v.string(), v.transform((s) => s.replace(/_([a-z0-9])/g, (_, c) => c.toUpperCase())))` |  |
| `toLowerCase` | function | `standard` | `v.pipe(v.string(), v.toLowerCase())` |  |
| `toUpperCase` | function | `standard` | `v.pipe(v.string(), v.toUpperCase())` |  |
| `capitalize` | function | `standard` | `v.pipe(v.string(), v.transform((s) => s.charAt(0).toUpperCase() + s.slice(1)))` |  |
| `uncapitalize` | function | `standard` | `v.pipe(v.string(), v.transform((s) => s.charAt(0).toLowerCase() + s.slice(1)))` |  |
| `splitKeyValue` | function | `standard` | `v.pipe(v.string(), v.transform((s) => Object.fromEntries(s.split(",").map((p) => p.split("=")))))` |  |
| `passthrough` | function | `not-needed` | `schema` | No transformation is no code |
| `passthroughSupertype` | function | `not-needed` | `schema` | Subtyping needs no transformation |
| `passthroughSubtype` | function | `standard` | `v.custom<Dog>((x) => isDog(x))` | Narrow with a refinement rather than an unchecked cast |
| `numberFromString` | const | `standard` | `v.pipe(v.unknown(), v.transform(Number), v.number())` |  |
| `bigintFromString` | const | `standard` | `v.pipe(v.string(), v.regex(/^-?\d+$/), v.transform(BigInt))` (or `v.rawTransform` that adds an issue where `BigInt` would throw) | A bare `BigInt(x)` transform turns "abc", "1.5" and "1e3" into a defect, so the regex check comes first |
| `dateFromString` | const | `standard` | `v.pipe(v.string(), v.isoTimestamp(), v.transform((s) => new Date(s)))` |  |
| `dateFromMillis` | const | `standard` | `v.pipe(v.number(), v.transform((ms) => new Date(ms)))` |  |
| `durationFromString` | const | `standard` | `v.pipe(v.string(), v.transform((s) => ms(s)))` | Milliseconds; `ms` from a tiny parser library |
| `durationFromNanos` | const | `standard` | `v.pipe(v.bigint(), v.transform((ns) => Number(ns / 1_000_000n)))` |  |
| `durationFromMillis` | const | `standard` | `v.pipe(v.number(), v.minValue(0))` | Already milliseconds |
| `byteSizeFromString` | const | `not-needed` | `v.pipe(v.string(), v.transform(parseBytes))` | No ByteSize type; a number of bytes |
| `byteSizeFromBigInt` | const | `not-needed` | `v.pipe(v.bigint(), v.minValue(0n))` | No ByteSize type |
| `byteSizeFromNumber` | const | `not-needed` | `v.pipe(v.number(), v.integer(), v.minValue(0))` | No ByteSize type |
| `errorFromJsonError` | const | `standard` | `v.pipe(v.object({ name: v.string(), message: v.string() }), v.transform((e) => Object.assign(new Error(e.message), { name: e.name })))` |  |
| `defectFromJson` | const | `standard` | `v.pipe(v.unknown(), v.transform((x) => (typeof x === "object" && x !== null && "message" in x ? new Error(String(x.message)) : x)))` | A defect is any thrown value (DL-27) |
| `optionFromNullOr` | function | `not-needed` | `inner.nullable().transform((x) => x ?? undefined)` | No Option |
| `optionFromUndefinedOr` | function | `not-needed` | `inner.optional()` | No Option |
| `optionFromNullishOr` | function | `not-needed` | `inner.nullish().transform((x) => x ?? undefined)` | No Option |
| `optionFromOptionalKey` | function | `not-needed` | `v.object({ nick: v.optional(v.string()) })` | No Option |
| `optionFromOptional` | function | `not-needed` | `v.object({ nick: v.optional(v.string()) })` | No Option |
| `urlFromString` | const | `standard` | `v.pipe(v.string(), v.url(), v.transform((s) => new URL(s)))` |  |
| `bigDecimalFromString` | const | `out-of-scope` | `v.pipe(v.string(), v.regex(/^-?\d+(\.\d+)?$/), v.transform((s) => new Decimal(s)))` | Decimal library (see BigDecimal) |
| `uint8ArrayFromBase64String` | const | `standard` | `v.pipe(v.string(), v.base64(), v.transform((s) => Uint8Array.fromBase64(s)))` | Node 24 (C-02; floor is Node ≥ 24, DL-36): `new Uint8Array(Buffer.from(s, 'base64'))`. |
| `stringFromBase64String` | const | `standard` | `v.pipe(v.string(), v.base64(), v.transform((s) => new TextDecoder().decode(Uint8Array.fromBase64(s))))` | Node 24 (C-02; floor is Node ≥ 24, DL-36): `new Uint8Array(Buffer.from(s, 'base64'))`. |
| `stringFromBase64UrlString` | const | `standard` | `v.pipe(v.string(), v.regex(/^[A-Za-z0-9_-]*={0,2}$/), v.transform((s) => new TextDecoder().decode(Uint8Array.fromBase64(s, { alphabet: "base64url" }))))` | Node 24 (C-02; floor is Node ≥ 24, DL-36): `new Uint8Array(Buffer.from(s, 'base64url'))`. |
| `stringFromHexString` | const | `standard` | `v.pipe(v.string(), v.hexadecimal(), v.transform((s) => new TextDecoder().decode(Uint8Array.fromHex(s))))` | Node 24 (C-02; floor is Node ≥ 24, DL-36): `new Uint8Array(Buffer.from(s, 'hex'))`. |
| `stringFromUriComponent` | const | `standard` | `v.pipe(v.string(), v.transform((s) => decodeURIComponent(s)))` |  |
| `fromJsonString` | function | `standard` | `v.pipe(v.string(), v.transform((s) => JSON.parse(s)), Payload)` |  |
| `fromFormData` | const | `standard` | `decode(Form)(Object.fromEntries(formData))` | Convert, then decode |
| `fromURLSearchParams` | const | `standard` | `decode(Query)(Object.fromEntries(url.searchParams))` | Convert, then decode |
| `timeZoneOffsetFromNumber` | const | `standard` | `v.pipe(v.number(), v.integer())` | Offset in milliseconds |
| `timeZoneNamedFromString` | const | `standard` | `v.pipe(v.string(), v.check((z) => Intl.supportedValuesOf("timeZone").includes(z)))` |  |
| `timeZoneFromString` | const | `standard` | `v.pipe(v.string(), v.check((z) => /^[+-]\d{2}:\d{2}$/.test(z) \|\| Intl.supportedValuesOf("timeZone").includes(z)))` |  |
| `dateTimeUtcFromString` | const | `standard` | `v.pipe(v.string(), v.isoTimestamp(), v.transform((s) => Temporal.Instant.from(s)))` | Application code; without Temporal `new Date(s)` |
| `dateTimeZonedFromString` | const | `standard` | `v.pipe(v.string(), v.transform((s) => Temporal.ZonedDateTime.from(s)))` | Application code Node 24 (C-02; floor is Node ≥ 24, DL-36): no native `Temporal`; use ms numbers and `Date`, or opt in to `temporal-polyfill`. |

## You already have this

Pairs of functions, promoted to a concept. The decode half is `.transform`; the encode half is the function you would have written anyway.

**The concept is gone; write this instead** (`not-needed`, 11)

- `SchemaTransformation.transformEffect` → `const dto = await use(decode(Dto)(input)); const user = await use(loadUser(dto.id));`
- `SchemaTransformation.passthrough` → `schema`
- `SchemaTransformation.passthroughSupertype` → `schema`
- `SchemaTransformation.byteSizeFromString` → `v.pipe(v.string(), v.transform(parseBytes))`
- `SchemaTransformation.byteSizeFromBigInt` → `v.pipe(v.bigint(), v.minValue(0n))`
- `SchemaTransformation.byteSizeFromNumber` → `v.pipe(v.number(), v.integer(), v.minValue(0))`
- `SchemaTransformation.optionFromNullOr` → `inner.nullable().transform((x) => x ?? undefined)`
- `SchemaTransformation.optionFromUndefinedOr` → `inner.optional()`
- `SchemaTransformation.optionFromNullishOr` → `inner.nullish().transform((x) => x ?? undefined)`
- `SchemaTransformation.optionFromOptionalKey` → `v.object({ nick: v.optional(v.string()) })`
- `SchemaTransformation.optionFromOptional` → `v.object({ nick: v.optional(v.string()) })`

**An open standard covers it** (`standard`, 33)

- `SchemaTransformation.transform` → `v.pipe(v.string(), v.transform((s) => s.length))`
- `SchemaTransformation.transformOptional` → `v.pipe(v.optional(v.string()), v.transform((s) => s ?? "n/a"))`
- `SchemaTransformation.trim` → `v.pipe(v.string(), v.trim())`
- `SchemaTransformation.snakeToCamel` → `v.pipe(v.string(), v.transform((s) => s.replace(/_([a-z0-9])/g, (_, c) => c.toUpperCase())))`
- `SchemaTransformation.toLowerCase` → `v.pipe(v.string(), v.toLowerCase())`
- `SchemaTransformation.toUpperCase` → `v.pipe(v.string(), v.toUpperCase())`
- `SchemaTransformation.capitalize` → `v.pipe(v.string(), v.transform((s) => s.charAt(0).toUpperCase() + s.slice(1)))`
- `SchemaTransformation.uncapitalize` → `v.pipe(v.string(), v.transform((s) => s.charAt(0).toLowerCase() + s.slice(1)))`
- `SchemaTransformation.splitKeyValue` → `v.pipe(v.string(), v.transform((s) => Object.fromEntries(s.split(",").map((p) => p.split("=")))))`
- `SchemaTransformation.passthroughSubtype` → `v.custom<Dog>((x) => isDog(x))`
- `SchemaTransformation.numberFromString` → `v.pipe(v.unknown(), v.transform(Number), v.number())`
- `SchemaTransformation.bigintFromString` → `v.pipe(v.string(), v.regex(/^-?\d+$/), v.transform(BigInt))` (or `v.rawTransform` that adds an issue where `BigInt` would throw)
- `SchemaTransformation.dateFromString` → `v.pipe(v.string(), v.isoTimestamp(), v.transform((s) => new Date(s)))`
- `SchemaTransformation.dateFromMillis` → `v.pipe(v.number(), v.transform((ms) => new Date(ms)))`
- `SchemaTransformation.durationFromString` → `v.pipe(v.string(), v.transform((s) => ms(s)))`
- `SchemaTransformation.durationFromNanos` → `v.pipe(v.bigint(), v.transform((ns) => Number(ns / 1_000_000n)))`
- `SchemaTransformation.durationFromMillis` → `v.pipe(v.number(), v.minValue(0))`
- `SchemaTransformation.errorFromJsonError` → `v.pipe(v.object({ name: v.string(), message: v.string() }), v.transform((e) => Object.assign(new Error(e.message), { name: e.name })))`
- `SchemaTransformation.defectFromJson` → `v.pipe(v.unknown(), v.transform((x) => (typeof x === "object" && x !== null && "message" in x ? new Error(String(x.message)) : x)))`
- `SchemaTransformation.urlFromString` → `v.pipe(v.string(), v.url(), v.transform((s) => new URL(s)))`
- `SchemaTransformation.uint8ArrayFromBase64String` → `v.pipe(v.string(), v.base64(), v.transform((s) => Uint8Array.fromBase64(s)))` (Node 24 (C-02; floor is Node ≥ 24, DL-36): `new Uint8Array(Buffer.from(s, 'base64'))`)
- `SchemaTransformation.stringFromBase64String` → `v.pipe(v.string(), v.base64(), v.transform((s) => new TextDecoder().decode(Uint8Array.fromBase64(s))))` (Node 24 (C-02; floor is Node ≥ 24, DL-36): `new Uint8Array(Buffer.from(s, 'base64'))`)
- `SchemaTransformation.stringFromBase64UrlString` → `v.pipe(v.string(), v.regex(/^[A-Za-z0-9_-]*={0,2}$/), v.transform((s) => new TextDecoder().decode(Uint8Array.fromBase64(s, { alphabet: "base64url" }))))` (Node 24 (C-02; floor is Node ≥ 24, DL-36): `new Uint8Array(Buffer.from(s, 'base64url'))`)
- `SchemaTransformation.stringFromHexString` → `v.pipe(v.string(), v.hexadecimal(), v.transform((s) => new TextDecoder().decode(Uint8Array.fromHex(s))))` (Node 24 (C-02; floor is Node ≥ 24, DL-36): `new Uint8Array(Buffer.from(s, 'hex'))`)
- `SchemaTransformation.stringFromUriComponent` → `v.pipe(v.string(), v.transform((s) => decodeURIComponent(s)))`
- `SchemaTransformation.fromJsonString` → `v.pipe(v.string(), v.transform((s) => JSON.parse(s)), Payload)`
- `SchemaTransformation.fromFormData` → `decode(Form)(Object.fromEntries(formData))`
- `SchemaTransformation.fromURLSearchParams` → `decode(Query)(Object.fromEntries(url.searchParams))`
- `SchemaTransformation.timeZoneOffsetFromNumber` → `v.pipe(v.number(), v.integer())`
- `SchemaTransformation.timeZoneNamedFromString` → `v.pipe(v.string(), v.check((z) => Intl.supportedValuesOf("timeZone").includes(z)))`
- `SchemaTransformation.timeZoneFromString` → `v.pipe(v.string(), v.check((z) => /^[+-]\d{2}:\d{2}$/.test(z) || Intl.supportedValuesOf("timeZone").includes(z)))`
- `SchemaTransformation.dateTimeUtcFromString` → `v.pipe(v.string(), v.isoTimestamp(), v.transform((s) => Temporal.Instant.from(s)))` (Node 24 (C-02; floor is Node ≥ 24, DL-36): no native `Temporal`; use ms numbers and `Date`, or opt in to `temporal-polyfill`)
- `SchemaTransformation.dateTimeZonedFromString` → `v.pipe(v.string(), v.transform((s) => Temporal.ZonedDateTime.from(s)))` (Node 24 (C-02; floor is Node ≥ 24, DL-36): no native `Temporal`; use ms numbers and `Date`, or opt in to `temporal-polyfill`)

**Not a better-effect job; use this** (`out-of-scope`, 1)

- `SchemaTransformation.bigDecimalFromString` → `v.pipe(v.string(), v.regex(/^-?\d+(\.\d+)?$/), v.transform((s) => new Decimal(s)))`

## Use these instead

A catalogue of conversion pairs. Validators ship the same ones as coercions and codecs.

- Nothing to install: `Number`, `BigInt`, `new Date`, `new URL`, `JSON.parse`, `Uint8Array.fromBase64` and their inverse methods
- [zod](https://www.npmjs.com/package/zod): `.transform`, `.pipe`, `z.coerce.*` and two-way `z.codec(in, out, { decode, encode })`. Fits because: covers both directions inside a Standard Schema validator; plain functions, MIT.
- [valibot](https://www.npmjs.com/package/valibot): `pipe(schema, transform(fn))` and ready-made `toNumber`-style actions. Fits because: same idea, modular bundle; Standard Schema v1, MIT.

## Notes and gaps

- Each catalogue row shows the decode direction as a validator expression. Where a two-way pair is really needed today, use the validator's codec feature; whether `@better-effect/schema` itself defines encoding is the existing Q-C08-11, so the pair type and its constructors are recorded as `open` under it.
- Middleware around parsing is not a schema feature in better-effect: `decode(schema)(input)` is an op, so `recover`, `mapError`, `timeout` and `traced` apply to it like to any other op.
- Effectful transformations are split in two steps: decode, then run an op on the decoded value (see SchemaGetter).
- Option-producing transformations disappear with Option: optional and nullable inputs normalise to `undefined`.

---
<!-- file: api/packages/effect/Scope.md -->

# packages/effect/Scope → better-effect

Upstream purpose: The lifetime container of upstream: a scope collects finalizers, can be forked into child scopes, and runs the finalizers (with the exit value) when closed. Effects that need cleanup declare a Scope requirement.

Module disposition: core → `scope(async (s) => …, { onExit: 'abort' })` and `resource(acquire, release)` in `@better-effect/core`, with `using` / `await using` and `AsyncDisposableStack` from the platform (CC-05)

Package fate: see package summary

## Exports (14)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Scope` | interface | `core` | The `s` in `scope(async (s) => …, { onExit: 'abort' })` for concurrency; a block with `await using` for resources |  |
| `Closeable` | interface | `platform` | `AsyncDisposableStack` (closeable by `await stack.disposeAsync()`) |  |
| `State` | namespace | `not-needed` | `stack.disposed` (boolean) on a `DisposableStack` | Open/closed state with finalizer lists is internal |
| `Scope` | const | `not-needed` | Nothing to request; write `await using x = …` or call `scope(…, { onExit: 'abort' })` where the lifetime starts | No Scope service in deps (CC-03) |
| `make` | const | `platform` | `await using stack = new AsyncDisposableStack()` | Or `scope(async (s) => …, { onExit: 'abort' })` when children are spawned |
| `makeUnsafe` | const | `platform` | `const stack = new AsyncDisposableStack()` (you own calling `disposeAsync()`) | No safe/unsafe pair |
| `provide` | const | `not-needed` | Nothing to provide; pass `s` (or the stack) as an argument to the function that needs it |  |
| `addFinalizerExit` | const | `core` | `const o = await settle(body); if (o.kind !== "ok") await rollback(o);` | Outcome-aware cleanup via `settle` (B-04) |
| `addFinalizer` | const | `platform` | `stack.defer(async () => { await conn.close(); })` | Or `await using conn = …` when the value is disposable |
| `fork` | const | `core` | A nested `scope(async (child) => …, { onExit: 'abort' })` inside the parent's body | Children are linked by `AbortSignal.any` (CC-02) |
| `forkUnsafe` | const | `core` | A nested `scope(async (child) => …, { onExit: 'abort' })` | Same; no unsafe variant |
| `close` | const | `platform` | Leave the `await using` block, or `await stack.disposeAsync()` |  |
| `closeUnsafe` | const | `platform` | `await stack.disposeAsync()` |  |
| `use` | const | `core` | `await scope(async (s) => { … }, { onExit: 'abort' })`, or simply a block: `{ await using db = await openDb(); … }` |  |

## You already have this

Lifetimes as a service you have to request. The language now has a keyword for this; it is five letters long.

**The concept is gone; write this instead** (`not-needed`, 3)

- `Scope.State` → `stack.disposed` (boolean) on a `DisposableStack`
- `Scope.Scope` (const) → Nothing to request; write `await using x = …` or call `scope(…, { onExit: 'abort' })` where the lifetime starts
- `Scope.provide` → Nothing to provide; pass `s` (or the stack) as an argument to the function that needs it

**The platform already does it** (`platform`, 6)

- `Scope.Closeable` → `AsyncDisposableStack` (closeable by `await stack.disposeAsync()`)
- `Scope.make` → `await using stack = new AsyncDisposableStack()`
- `Scope.makeUnsafe` → `const stack = new AsyncDisposableStack()` (you own calling `disposeAsync()`)
- `Scope.addFinalizer` → `stack.defer(async () => { await conn.close(); })`
- `Scope.close` → Leave the `await using` block, or `await stack.disposeAsync()`
- `Scope.closeUnsafe` → `await stack.disposeAsync()`

## Use these instead

Explicit resource management, hand-rolled before the language shipped it. `await using` has since arrived.

- Nothing to install: `using` / `await using`, `Symbol.dispose` / `Symbol.asyncDispose`, `DisposableStack` / `AsyncDisposableStack` (ES2026; Node 24+, TypeScript ≥ 5.2 for the syntax)
- [disposablestack](https://www.npmjs.com/package/disposablestack): spec-compliant polyfill of `DisposableStack` / `AsyncDisposableStack` and the dispose symbols. Fits because: lets the same code run on Node 22 (C-02) until the floor moves; no API of its own, MIT.
- [core-js](https://www.npmjs.com/package/core-js): broader polyfill set that also covers explicit resource management. Fits because: only if you already ship it; standard semantics, MIT.

## Notes and gaps

- G1 parity row "Scope, acquireRelease → `using` / `await using` + `resource(acquire, release)`". A lifetime is a block: resources declared with `await using` are disposed in reverse order when the block exits by return, failure, defect or abort (QG-10).
- `scope(async (s) => …, { onExit: 'abort' })` is the concurrency scope: it owns child ops (`s.spawn`), joins or aborts them, then disposes resources LIFO (RT-02). There is no Scope requirement in `R` and nothing to provide; the scope is lexical.
- Finalizers that need the outcome (upstream `addFinalizerExit`): `const o = await settle(body); if (o.kind !== "ok") await rollback();`. The four kinds replace inspecting an Exit (B-04).
- Dynamic sets of finalizers (register cleanup in a loop, or hand ownership elsewhere with `stack.move()`) use the platform `AsyncDisposableStack`.
- Sketch (example only): `await using stack = new AsyncDisposableStack(); const dir = stack.use(await tempDir()); stack.defer(() => log.info("done"));`

---
<!-- file: api/packages/effect/ScopedCache.md -->

# packages/effect/ScopedCache → better-effect

Upstream purpose: A keyed cache whose values are scoped resources: each entry owns a scope, lookups share in-flight acquisition, entries expire by TTL or capacity, and an evicted or invalidated entry has its resources released.

Module disposition: new-in-be → `@better-effect/wire` `keyed((key) => wire({…}), { idleTtl, capacity })` with leases (proposal N-C09-04)

Package fate: see package summary

## Exports (18)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `ScopedCache` | interface | `new-in-be` | The handle returned by `keyed(factory, options)` from `@better-effect/wire` (N-C09-04) |  |
| `State` | type | `not-needed` | Nothing to write; open/closed is the handle's own business, ended by `await using pools = keyed(…)` |  |
| `Entry` | interface | `not-needed` | Nothing to write; callers see a lease (`lease.deps`), not the entry record |  |
| `makeWith` | const | `open` | Q-C11-05: result-dependent TTL for `keyed`? Today: `keyed(factory, { idleTtl: 60_000, capacity: 50 })` | Upstream computes TTL from the acquisition exit |
| `make` | const | `new-in-be` | `keyed((key: string) => wire({ conn: () => connect(key) }), { idleTtl: 60_000, capacity: 50 })` | N-C09-04 |
| `get` | const | `new-in-be` | `await using lease = await pools.get(key, signal); lease.deps.conn` | N-C09-04; the lease is the scope |
| `getOption` | const | `open` | Q-C08-09 (extended to `keyed`): non-building lookup `pools.peek(key)`? Today: `await pools.get(key, signal)` always builds on a miss | Introspection question |
| `getSuccess` | const | `open` | Q-C08-09 (extended to `keyed`): `pools.peek(key)`? | Introspection question |
| `set` | const | `not-needed` | No seeding; let the factory return the prebuilt value: `keyed((k) => wire({ conn: () => prebuilt.get(k) ?? connect(k) }))` | A resource placed from outside has no owner to dispose it |
| `has` | const | `open` | Q-C08-09 (extended to `keyed`): `pools.has(key)`? | Introspection question |
| `invalidate` | const | `new-in-be` | `pools.invalidate(key)` (disposed after the last lease returns) | N-C09-04 |
| `invalidateWhen` | const | `new-in-be` | `await using lease = await pools.get(key, signal); if (isStale(lease.deps)) pools.invalidate(key);` | N-C09-04; a predicate is an `if` |
| `refresh` | const | `new-in-be` | `pools.invalidate(key); await using lease = await pools.get(key, signal);` | N-C09-04; rebuilds on the next `get` |
| `invalidateAll` | const | `new-in-be` | `pools.clear()` (proposed addition to N-C09-04); at shutdown `await pools[Symbol.asyncDispose]()` | See notes |
| `size` | const | `open` | Q-C08-09 (extended to `keyed`): expose `size`? | Introspection question |
| `keys` | const | `open` | Q-C08-09 (extended to `keyed`): expose iteration over live entries? | Introspection question |
| `values` | const | `open` | Q-C08-09 (extended to `keyed`): expose iteration over live entries? | Introspection question |
| `entries` | const | `open` | Q-C08-09 (extended to `keyed`): expose iteration over live entries? | Introspection question |

## You already have this

A cache for things that must be closed. The interesting part is not the map; it is knowing when nobody is using an entry any more.

**The concept is gone; write this instead** (`not-needed`, 3)

- `ScopedCache.State` → Nothing to write; open/closed is the handle's own business, ended by `await using pools = keyed(…)`
- `ScopedCache.Entry` → Nothing to write; callers see a lease (`lease.deps`), not the entry record
- `ScopedCache.set` → No seeding; let the factory return the prebuilt value: `keyed((k) => wire({ conn: () => prebuilt.get(k) ?? connect(k) }))`

## Notes and gaps

- Reuses N-C09-04: `keyed(factory, { idleTtl, capacity })`. `await using lease = await pools.get(key, signal)` gives `lease.deps`; an entry with no leases is disposed after `idleTtl`; in-flight builds for a key are shared; a failed build is not cached.
- Why not `memo`: `memo` caches values and may drop them at any time. A resource may only be disposed when no caller holds it, which needs the lease count of `keyed`. This answers the question the index raised for this module ("does `memo` dispose values on eviction?"): no; disposable values go through `keyed`.
- Q-C11-05 (open): upstream offers a time-to-live computed from the acquisition result (`makeWith`) and capacity eviction. `keyed` has `idleTtl` and `capacity`. Is a result-dependent or absolute TTL needed for keyed resources (for example credentials that expire at a known time), e.g. `keyed(factory, { ttl: (deps) => ms })`?
- Introspection (`has`, `size`, `keys`, `values`, `entries`, non-loading lookups) follows Q-C08-09 from the Cache module: one decision for `memo` and `keyed`.
- Proposed small addition to N-C09-04 (noted, not a new proposal): `pools.clear()` to dispose every idle entry and mark the rest for disposal when their leases return; the handle itself is `AsyncDisposable` for shutdown.
- Sketch (example only): `const tenantDb = keyed((tenant: string) => wire({ db: () => openTenantDb(tenant) }), { idleTtl: 60_000, capacity: 50 }); await using lease = await tenantDb.get(tenantId, signal); await lease.deps.db.query(sql, { signal });`

---
<!-- file: api/packages/effect/ScopedRef.md -->

# packages/effect/ScopedRef → better-effect

Upstream purpose: A reference holding a scoped resource: setting a new value acquires the replacement, swaps it in and releases the previous one; closing the surrounding scope releases the current one.

Module disposition: new-in-be → `@better-effect/wire` `lazy()` handle with `refresh()` (proposal N-C09-05)

Package fate: see package summary

## Exports (6)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `ScopedRef` | interface | `new-in-be` | The handle returned by `lazy(factory)` from `@better-effect/wire` (N-C09-05) |  |
| `fromAcquire` | const | `new-in-be` | `const conn = lazy(() => connect(url))` | N-C09-05; the factory returns a disposable |
| `getUnsafe` | const | `not-needed` | `const c = await conn()` once, then keep `c` for synchronous use | No sync accessor: the value may not be built yet |
| `get` | const | `new-in-be` | `const c = await conn()` | N-C09-05 |
| `make` | const | `new-in-be` | `const conn = lazy(() => initialValue)` | N-C09-05 |
| `set` | const | `new-in-be` | `target = urlB; await conn.refresh()` (the factory reads `target`) | N-C09-05; old value disposed after the swap |

## You already have this

A variable that closes its old value when you assign a new one. The lazy handle does that under the name `refresh`.

**The concept is gone; write this instead** (`not-needed`, 1)

- `ScopedRef.getUnsafe` → `const c = await conn()` once, then keep `c` for synchronous use

## Notes and gaps

- Reuses N-C09-05: `lazy(factory)` handle; `await handle()` reads, `await handle.refresh()` builds a replacement, swaps on success and disposes the previous value once its in-flight users are done.
- Upstream `set` takes a new acquisition effect each time. With `lazy` the factory is fixed, so "swap to something different" is done by having the factory read what to build: `let target = urlA; const conn = lazy(() => connect(target)); target = urlB; await conn.refresh();`.
- There is no synchronous getter: the first read may have to build. Code that needs a sync value awaits once at start-up and keeps the result.

---
<!-- file: api/packages/effect/SemVer.md -->

# packages/effect/SemVer → better-effect

Upstream purpose: Semantic Versioning 2.0 values: parsing and formatting, component access, precedence comparison, min/max/clamp, prerelease and build metadata edits, and version bumps.

Module disposition: out-of-scope → a semver library used directly (`semver.parse`, `semver.compare`, `semver.inc`); better-effect ships no version type

Package fate: see package summary

## Exports (47)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `SemVer` | interface | `out-of-scope` | `semver.SemVer` (class instance with `major`, `minor`, `patch`, `prerelease`, `build`), or just the string |  |
| `SemVerError` | class | `out-of-scope` | `semver.parse(input) === null`; the constructor `new semver.SemVer(input)` throws `TypeError` | In an op: `fail(new BadVersion({ input }))` |
| `isSemVerError` | const | `out-of-scope` | `e instanceof TypeError` around `new semver.SemVer(input)`; better: check `semver.valid(input)` first |  |
| `invalid` | const | `out-of-scope` | `semver.valid(input) === null` |  |
| `tryParse` | const | `out-of-scope` | `semver.parse(input)` (`SemVer \| null`) |  |
| `parseComponent` | const | `platform` | `/^(0\|[1-9]\d*)$/.test(part) ? Number(part) : undefined` |  |
| `prereleaseIdentifier` | const | `out-of-scope` | `semver.prerelease("1.2.3-beta.1")` → `["beta", 1]` |  |
| `Core` | type | `out-of-scope` | `const { major, minor, patch } = semver.parse(v)!` |  |
| `sameCore` | const | `out-of-scope` | `semver.coerce(a)!.version === semver.coerce(b)!.version` | `coerce` drops prerelease and build |
| `compareCore` | const | `out-of-scope` | `semver.compare(semver.coerce(a)!, semver.coerce(b)!)` |  |
| `isSemVer` | const | `out-of-scope` | `v instanceof semver.SemVer` |  |
| `Components` | interface | `out-of-scope` | Fields of `semver.SemVer`: `{ major, minor, patch, prerelease, build }` |  |
| `VersionString` | type | `platform` | `` type VersionString = `${number}.${number}.${number}${string}` `` (template literal type) |  |
| `Input` | type | `out-of-scope` | `string \| semver.SemVer` (every `semver` function accepts both) |  |
| `make` | const | `out-of-scope` | `new semver.SemVer("1.2.3")` |  |
| `parse` | const | `out-of-scope` | `semver.parse(input) ?? fail(new BadVersion({ input }))` inside an op |  |
| `parseUnsafe` | const | `out-of-scope` | `new semver.SemVer(input)` (throws on invalid input) |  |
| `fromInput` | const | `out-of-scope` | `semver.parse(input)` (accepts a string or a `SemVer`) |  |
| `fromInputUnsafe` | const | `out-of-scope` | `new semver.SemVer(input)` |  |
| `format` | const | `out-of-scope` | `v.format()` or `String(v)` |  |
| `isPrerelease` | const | `out-of-scope` | `semver.prerelease(v) !== null` |  |
| `hasBuild` | const | `out-of-scope` | `semver.parse(v)!.build.length > 0` |  |
| `isInitialDevelopment` | const | `out-of-scope` | `semver.major(v) === 0` |  |
| `Order` | const | `out-of-scope` | `semver.compare` (use as `versions.toSorted(semver.compare)`) | No Order type class; a comparator function |
| `Equivalence` | const | `out-of-scope` | `semver.eq` | Build metadata is ignored, as the spec says |
| `equals` | const | `out-of-scope` | `semver.eq(a, b)` |  |
| `isLessThan` | const | `out-of-scope` | `semver.lt(a, b)` |  |
| `isLessThanOrEqualTo` | const | `out-of-scope` | `semver.lte(a, b)` |  |
| `isGreaterThan` | const | `out-of-scope` | `semver.gt(a, b)` |  |
| `isGreaterThanOrEqualTo` | const | `out-of-scope` | `semver.gte(a, b)` |  |
| `between` | const | `out-of-scope` | `semver.gte(v, lo) && semver.lte(v, hi)`, or `semver.satisfies(v, ">=" + lo + " <=" + hi)` |  |
| `min` | const | `out-of-scope` | `semver.lt(a, b) ? a : b`; of a list: `versions.toSorted(semver.compare)[0]` |  |
| `max` | const | `out-of-scope` | `semver.gt(a, b) ? a : b`; of a list: `versions.toSorted(semver.rcompare)[0]` |  |
| `clamp` | const | `out-of-scope` | `semver.lt(v, lo) ? lo : semver.gt(v, hi) ? hi : v` |  |
| `withPrerelease` | const | `out-of-scope` | `semver.coerce(v)!.version + "-beta.1"` |  |
| `withBuild` | const | `platform` | `v.split("+")[0] + "+" + build` | Build metadata is a string suffix |
| `release` | const | `out-of-scope` | `semver.coerce(v)!.version` | Strips prerelease and build |
| `bumpMajor` | const | `out-of-scope` | `semver.inc(v, "major")` |  |
| `bumpMinor` | const | `out-of-scope` | `semver.inc(v, "minor")` |  |
| `bumpPatch` | const | `out-of-scope` | `semver.inc(v, "patch")` |  |
| `bumpPremajor` | const | `out-of-scope` | `semver.inc(v, "premajor", "beta")` |  |
| `bumpPreminor` | const | `out-of-scope` | `semver.inc(v, "preminor", "beta")` |  |
| `bumpPrepatch` | const | `out-of-scope` | `semver.inc(v, "prepatch", "beta")` |  |
| `bumpPrerelease` | const | `out-of-scope` | `semver.inc(v, "prerelease", "beta")` |  |
| `ReleaseType` | type | `out-of-scope` | `semver.ReleaseType` (`"major" \| "minor" \| "patch" \| "premajor" \| …`) |  |
| `bump` | const | `out-of-scope` | `semver.inc(v, releaseType, identifier)` |  |
| `difference` | const | `out-of-scope` | `semver.diff(a, b)` (`"major" \| "minor" \| "patch" \| … \| null`) |  |

## You already have this

A second implementation of the spec npm itself implements. The first one has rather more test coverage by now.

**The platform already does it** (`platform`, 3)

- `SemVer.parseComponent` → `/^(0|[1-9]\d*)$/.test(part) ? Number(part) : undefined`
- `SemVer.VersionString` → `` type VersionString = `${number}.${number}.${number}${string}` `` (template literal type)
- `SemVer.withBuild` → `v.split("+")[0] + "+" + build`

**Not a better-effect job; use this** (`out-of-scope`, 44)

- `SemVer.SemVer` → `semver.SemVer` (class instance with `major`, `minor`, `patch`, `prerelease`, `build`), or just the string
- `SemVer.SemVerError` → `semver.parse(input) === null`; the constructor `new semver.SemVer(input)` throws `TypeError`
- `SemVer.isSemVerError` → `e instanceof TypeError` around `new semver.SemVer(input)`; better: check `semver.valid(input)` first
- `SemVer.invalid` → `semver.valid(input) === null`
- `SemVer.tryParse` → `semver.parse(input)` (`SemVer | null`)
- `SemVer.prereleaseIdentifier` → `semver.prerelease("1.2.3-beta.1")` → `["beta", 1]`
- `SemVer.Core` → `const { major, minor, patch } = semver.parse(v)!`
- `SemVer.sameCore` → `semver.coerce(a)!.version === semver.coerce(b)!.version`
- `SemVer.compareCore` → `semver.compare(semver.coerce(a)!, semver.coerce(b)!)`
- `SemVer.isSemVer` → `v instanceof semver.SemVer`
- `SemVer.Components` → Fields of `semver.SemVer`: `{ major, minor, patch, prerelease, build }`
- `SemVer.Input` → `string | semver.SemVer` (every `semver` function accepts both)
- `SemVer.make` → `new semver.SemVer("1.2.3")`
- `SemVer.parse` → `semver.parse(input) ?? fail(new BadVersion({ input }))` inside an op
- `SemVer.parseUnsafe` → `new semver.SemVer(input)` (throws on invalid input)
- `SemVer.fromInput` → `semver.parse(input)` (accepts a string or a `SemVer`)
- `SemVer.fromInputUnsafe` → `new semver.SemVer(input)`
- `SemVer.format` → `v.format()` or `String(v)`
- `SemVer.isPrerelease` → `semver.prerelease(v) !== null`
- `SemVer.hasBuild` → `semver.parse(v)!.build.length > 0`
- `SemVer.isInitialDevelopment` → `semver.major(v) === 0`
- `SemVer.Order` → `semver.compare` (use as `versions.toSorted(semver.compare)`)
- `SemVer.Equivalence` → `semver.eq`
- `SemVer.equals` → `semver.eq(a, b)`
- `SemVer.isLessThan` → `semver.lt(a, b)`
- `SemVer.isLessThanOrEqualTo` → `semver.lte(a, b)`
- `SemVer.isGreaterThan` → `semver.gt(a, b)`
- `SemVer.isGreaterThanOrEqualTo` → `semver.gte(a, b)`
- `SemVer.between` → `semver.gte(v, lo) && semver.lte(v, hi)`, or `semver.satisfies(v, ">=" + lo + " <=" + hi)`
- `SemVer.min` → `semver.lt(a, b) ? a : b`; of a list: `versions.toSorted(semver.compare)[0]`
- `SemVer.max` → `semver.gt(a, b) ? a : b`; of a list: `versions.toSorted(semver.rcompare)[0]`
- `SemVer.clamp` → `semver.lt(v, lo) ? lo : semver.gt(v, hi) ? hi : v`
- `SemVer.withPrerelease` → `semver.coerce(v)!.version + "-beta.1"`
- `SemVer.release` → `semver.coerce(v)!.version`
- `SemVer.bumpMajor` → `semver.inc(v, "major")`
- `SemVer.bumpMinor` → `semver.inc(v, "minor")`
- `SemVer.bumpPatch` → `semver.inc(v, "patch")`
- `SemVer.bumpPremajor` → `semver.inc(v, "premajor", "beta")`
- `SemVer.bumpPreminor` → `semver.inc(v, "preminor", "beta")`
- `SemVer.bumpPrepatch` → `semver.inc(v, "prepatch", "beta")`
- `SemVer.bumpPrerelease` → `semver.inc(v, "prerelease", "beta")`
- `SemVer.ReleaseType` → `semver.ReleaseType` (`"major" | "minor" | "patch" | "premajor" | …`)
- `SemVer.bump` → `semver.inc(v, releaseType, identifier)`
- `SemVer.difference` → `semver.diff(a, b)` (`"major" | "minor" | "patch" | … | null`)

## Use these instead

Version arithmetic in an effect library, for symmetry with everything else in an effect library. `semver` has been doing this since 2011.

- [semver](https://www.npmjs.com/package/semver): the npm reference implementation: parse, compare, increment, ranges, `satisfies`. Fits because: plain functions on strings, what the ecosystem already agrees with, ISC.
- [compare-versions](https://www.npmjs.com/package/compare-versions): small compare / validate / `satisfies` for when you only need ordering. Fits because: tiny, zero dependencies, works in browsers and edge runtimes, MIT.

## Notes and gaps

- Out of scope by RC-3 / DL-03 (no standard library for everything). Version strings stay strings at the edges; validate them in your Standard Schema validator with a refinement (`v.pipe(v.string(), v.check((s) => semver.valid(s) !== null))`) and `decode` through `@better-effect/schema`.
- Snippets below assume `import semver from "semver"`. Functions return `null` for invalid input; inside an op turn that into a typed failure: `const v = semver.parse(input) ?? fail(new BadVersion({ input }))`.
- Sorting: `versions.toSorted(semver.compare)`; newest first: `versions.toSorted(semver.rcompare)`.

---
<!-- file: api/packages/effect/SemVerRange.md -->

# packages/effect/SemVerRange → better-effect

Upstream purpose: Version ranges for Semantic Versioning: parsing and formatting of comparator sets, constructors for caret, tilde, exact and bounded ranges, matching a version against a range and picking the highest or lowest matching version.

Module disposition: out-of-scope → a semver library used directly (`semver.satisfies`, `semver.maxSatisfying`, `new semver.Range(…)`)

Package fate: see package summary

## Exports (21)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `SemVerRange` | interface | `out-of-scope` | `semver.Range` instance, or just the range string (`"^1.2.0"`) |  |
| `MatchOptions` | interface | `out-of-scope` | `{ includePrerelease: true }` as the last argument of `semver.satisfies` |  |
| `isSemVerRange` | const | `out-of-scope` | `r instanceof semver.Range` |  |
| `parse` | const | `out-of-scope` | `semver.validRange(input) ?? fail(new BadRange({ input }))` inside an op |  |
| `parseUnsafe` | const | `out-of-scope` | `new semver.Range(input)` (throws on invalid input) |  |
| `Input` | type | `out-of-scope` | `string \| semver.Range` |  |
| `fromInput` | const | `out-of-scope` | `semver.validRange(input)` (`string \| null`) |  |
| `fromInputUnsafe` | const | `out-of-scope` | `new semver.Range(input)` |  |
| `any` | const | `out-of-scope` | `"*"` |  |
| `exact` | const | `out-of-scope` | `"1.2.3"` (or `"=1.2.3"`) |  |
| `greaterThan` | const | `out-of-scope` | `">1.2.3"` |  |
| `greaterThanOrEqualTo` | const | `out-of-scope` | `">=1.2.3"` |  |
| `lessThan` | const | `out-of-scope` | `"<2.0.0"` |  |
| `lessThanOrEqualTo` | const | `out-of-scope` | `"<=2.0.0"` |  |
| `caret` | const | `out-of-scope` | `"^1.2.3"` |  |
| `tilde` | const | `out-of-scope` | `"~1.2.3"` |  |
| `between` | const | `out-of-scope` | `"1.2.3 - 2.0.0"` (hyphen range) or `">=1.2.3 <=2.0.0"` |  |
| `format` | const | `out-of-scope` | `new semver.Range(input).format()` (normalised string) |  |
| `matches` | const | `out-of-scope` | `semver.satisfies(version, range)` |  |
| `maxSatisfying` | const | `out-of-scope` | `semver.maxSatisfying(versions, range)` (`string \| null`) |  |
| `minSatisfying` | const | `out-of-scope` | `semver.minSatisfying(versions, range)` (`string \| null`) |  |

## You already have this

Caret and tilde, re-derived. Getting `^0.0.3` right is exactly the kind of thing you want someone else to have already debugged.

**Not a better-effect job; use this** (`out-of-scope`, 21)

- `SemVerRange.SemVerRange` → `semver.Range` instance, or just the range string (`"^1.2.0"`)
- `SemVerRange.MatchOptions` → `{ includePrerelease: true }` as the last argument of `semver.satisfies`
- `SemVerRange.isSemVerRange` → `r instanceof semver.Range`
- `SemVerRange.parse` → `semver.validRange(input) ?? fail(new BadRange({ input }))` inside an op
- `SemVerRange.parseUnsafe` → `new semver.Range(input)` (throws on invalid input)
- `SemVerRange.Input` → `string | semver.Range`
- `SemVerRange.fromInput` → `semver.validRange(input)` (`string | null`)
- `SemVerRange.fromInputUnsafe` → `new semver.Range(input)`
- `SemVerRange.any` → `"*"`
- `SemVerRange.exact` → `"1.2.3"` (or `"=1.2.3"`)
- `SemVerRange.greaterThan` → `">1.2.3"`
- `SemVerRange.greaterThanOrEqualTo` → `">=1.2.3"`
- `SemVerRange.lessThan` → `"<2.0.0"`
- `SemVerRange.lessThanOrEqualTo` → `"<=2.0.0"`
- `SemVerRange.caret` → `"^1.2.3"`
- `SemVerRange.tilde` → `"~1.2.3"`
- `SemVerRange.between` → `"1.2.3 - 2.0.0"` (hyphen range) or `">=1.2.3 <=2.0.0"`
- `SemVerRange.format` → `new semver.Range(input).format()` (normalised string)
- `SemVerRange.matches` → `semver.satisfies(version, range)`
- `SemVerRange.maxSatisfying` → `semver.maxSatisfying(versions, range)` (`string | null`)
- `SemVerRange.minSatisfying` → `semver.minSatisfying(versions, range)` (`string | null`)

## Use these instead

npm's range grammar, rebuilt next to an effect system. The package that defined the grammar is one install away.

- [semver](https://www.npmjs.com/package/semver): the npm reference implementation: parse, compare, increment, ranges, `satisfies`. Fits because: plain functions on strings, what the ecosystem already agrees with, ISC.
- [compare-versions](https://www.npmjs.com/package/compare-versions): small compare / validate / `satisfies` for when you only need ordering. Fits because: tiny, zero dependencies, works in browsers and edge runtimes, MIT.

## Notes and gaps

- Out of scope for the same reason as SemVer (RC-3, DL-03). Ranges stay strings; the library parses them where they are used.
- Prerelease matching follows npm rules by default (a prerelease only matches a range that names the same `major.minor.patch` with a prerelease); pass `{ includePrerelease: true }` to change it.
- Snippets assume `import semver from "semver"`. `semver.validRange(input)` returns `null` for an invalid range; in an op: `semver.validRange(input) ?? fail(new BadRange({ input }))`.

---
<!-- file: api/packages/effect/Semaphore.md -->

# packages/effect/Semaphore → better-effect

Upstream purpose: A counting semaphore for fibers: take and release permits, run an effect while holding permits (waiting or only-if-available), scoped acquisition, and resizing.

Module disposition: package → `@better-effect/sync` `semaphore(permits)`; permits are `Disposable`, released by `using`

Package fate: see package summary

## Exports (14)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Semaphore` | interface | `package` | The handle returned by `semaphore(permits)` from `@better-effect/sync` |  |
| `makeUnsafe` | const | `package` | `const sem = semaphore(5)` | No safe/unsafe pair: creating one is not an effect |
| `isSemaphore` | const | `not-needed` | Nothing to check; you created it and its type says so |  |
| `make` | const | `package` | `const sem = semaphore(5)` |  |
| `resize` | const | `open` | Q-C11-06: `sem.resize(n)`? Today: capacity is fixed at `semaphore(n)` | Adaptive concurrency limits |
| `withPermits` | const | `package` | `using _p = await sem.acquire({ permits: 2, signal }); return await use(work);` |  |
| `withPermitsTraced` | const | `package` | `traced("db.permit", acquire)` around the acquire only, then run the body outside that span | Span from `@better-effect/otel`; no separate traced variant (times only the queue wait; wrapping the body too would time the body as well) |
| `withPermit` | const | `package` | `using _p = await sem.acquire({ signal }); return await use(work);` |  |
| `withPermitsIfAvailable` | const | `package` | `using p = sem.tryAcquire({ permits: 2 }); if (!p) return undefined; return await use(work);` | `undefined` replaces `None` |
| `take` | const | `package` | `const permit = await sem.acquire({ permits: 2, signal })` |  |
| `takeScoped` | const | `package` | `using permit = await sem.acquire({ permits: 2, signal })` | The block is the scope |
| `takeIfAvailable` | const | `package` | `const permit = sem.tryAcquire()` (`Disposable \| undefined`) |  |
| `release` | const | `platform` | `permit[Symbol.dispose]()`; normally implicit at the end of the `using` block |  |
| `releaseAll` | const | `platform` | `using held = new DisposableStack(); held.use(await sem.acquire({ signal }));` then the block end (or `held.dispose()`) releases everything you hold | Release what you own, not what others hold |

## You already have this

Fourteen exports, most of them different ways to remember calling `release`. `using` remembers for you.

**The concept is gone; write this instead** (`not-needed`, 1)

- `Semaphore.isSemaphore` → Nothing to check; you created it and its type says so

**The platform already does it** (`platform`, 2)

- `Semaphore.release` → `permit[Symbol.dispose]()`; normally implicit at the end of the `using` block
- `Semaphore.releaseAll` → `using held = new DisposableStack(); held.use(await sem.acquire({ signal }));` then the block end (or `held.dispose()`) releases everything you hold

## Notes and gaps

- G1 parity row "Semaphore → `semaphore`" (`@better-effect/sync`, S4). Uses the shape assumed by the parallel batch (to confirm in the `@better-effect/sync` design): `semaphore(permits)` returns `{ acquire(opts?): Promise<Disposable>, tryAcquire(opts?): Disposable | undefined, available, capacity }` with `opts = { permits?, signal?, partition? }`.
- A permit is released by disposal (CC-05), so `release` / `releaseAll` have no free-standing equivalent, and a permit cannot be released twice or forgotten on a failure path.
- `acquire` rejects with the abort reason when `signal` fires while waiting (CC-02), which replaces interruption of a waiting fiber.
- Q-C11-06 (open): does `semaphore` support changing capacity at run time (`sem.resize(n)`), as upstream does? Use case: adaptive concurrency limits. Without it, the limit is fixed at construction.
- For "run at most n of these ops at once" without holding a handle, `all(ops, { concurrency: n })` in `@better-effect/core` is simpler.
- Sketch (example only): `const db = semaphore(5); const guarded = op<{ deps: { db: Db } }>('guarded')(async ({ use, signal }) => { using _permit = await db.acquire({ signal }); return use(query); });`

---
<!-- file: api/packages/effect/Sink.md -->

# packages/effect/Sink → better-effect

Upstream purpose: The consuming end of a stream: a description of how to fold incoming chunks into a final value, possibly stopping early and handing back leftovers, with constructors (collect, fold, reduce, forEach, head, last, count, sum, take…), input/output mappers, error handling and timing wrappers.

Module disposition: package → `@better-effect/stream` terminal operators `collect`, `forEach`, `drain` (each returns an `Op`), a `for await` loop for custom folds, and `WritableStream` / `pipeTo` for byte sinks

Package fate: see package summary

## Exports (80)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Sink` | interface | `package` | A terminal function: `(source: AsyncIterable<T>) => Op<A, E, R>`; for bytes a `WritableStream<Uint8Array>` | No Sink type |
| `End` | type | `not-needed` | Nothing to write; the consumer's return value is the result, there are no leftovers |  |
| `SinkUnify` | interface | `not-needed` | Nothing to write; no unification hooks (DL-02) |  |
| `SinkUnifyIgnore` | interface | `not-needed` | Nothing to write; no unification hooks (DL-02) |  |
| `Sink` | namespace | `not-needed` | Nothing to write; `ValueOf<typeof consume>` (N-C08-03) on the op if a type must be extracted |  |
| `isSink` | const | `not-needed` | `typeof consume === "function"` |  |
| `fromChannel` | const | `not-needed` | Nothing to write; there is no Channel layer under streams (see Channel) |  |
| `fromWritableStream` | const | `platform` | `await readable.pipeTo(writable, { signal })` | WHATWG Streams |
| `fromTransform` | const | `platform` | `readable.pipeThrough(transform).pipeTo(writable, { signal })` |  |
| `toChannel` | const | `not-needed` | Nothing to write; there is no Channel layer under streams |  |
| `make` | const | `platform` | `const consume = (src: AsyncIterable<T>) => op()(async () => { let n = 0; for await (const x of src) n += size(x); return n; })` | A consumer is a function over an async iterable |
| `make` | namespace | `not-needed` | Nothing to write; the consumer's signature is its type |  |
| `fromEffectEnd` | const | `core` | `await use(sub)` (an op that ignores the stream is just an op) |  |
| `fromEffect` | const | `core` | `await use(sub)` |  |
| `fromQueue` | const | `package` | `await use(forEach(stream, (x) => ch.send(x, signal)))` with `channel` from `@better-effect/sync` | Backpressure comes from awaiting `send` |
| `fromPubSub` | const | `package` | `await use(forEach(stream, (x) => events.publish(x)))` with `topic` from `@better-effect/sync` (N-C10-02) |  |
| `succeed` | const | `not-needed` | Nothing to write; a value you already have needs no consumer: `const result = 42` |  |
| `sync` | const | `not-needed` | `const result = compute()` |  |
| `suspend` | const | `not-needed` | Nothing to write; a function is already lazy: `const consume = (src) => …` |  |
| `fail` | const | `core` | `return fail(new Rejected())` in the op that consumes the stream |  |
| `failSync` | const | `core` | `return fail(makeError())` |  |
| `failCause` | const | `platform` | `throw new Error("bug")` (a defect, DL-27) |  |
| `failCauseSync` | const | `platform` | `throw makeDefect()` |  |
| `die` | const | `platform` | `throw new Error("unreachable")` |  |
| `never` | const | `platform` | `await new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason)))` | Wait until aborted |
| `ignoreLeftover` | const | `not-needed` | Nothing to write; there are no leftovers. `break` stops the source |  |
| `drain` | const | `package` | `await use(drain(stream))` | N-C08-05 |
| `fold` | const | `platform` | `let acc = init; for await (const x of stream) acc = step(acc, x);` | A `for await` loop with `break` is the consumer |
| `foldArray` | const | `platform` | `let acc = init; for await (const x of stream) acc = step(acc, x);` | No chunks |
| `foldUntil` | const | `platform` | `let acc = init; for await (const x of stream) { acc = step(acc, x); if (done(acc)) break; }` |  |
| `every` | const | `platform` | `let all = true; for await (const x of stream) if (!pred(x)) { all = false; break; }` |  |
| `some` | const | `platform` | `let any = false; for await (const x of stream) if (pred(x)) { any = true; break; }` |  |
| `map` | const | `platform` | `const out = f(await use(collect(stream)))` | Transform the result with an expression |
| `as` | const | `platform` | `await use(drain(stream)); const out = value;` |  |
| `mapInput` | const | `package` | `collect(map(stream, f))` | Map the stream before the terminal (`map`, N-C08-05) |
| `mapInputEffect` | const | `package` | `collect(mapOp(stream, f, { concurrency: 1 }))` | `mapOp`, N-C08-05 |
| `mapInputArray` | const | `package` | `collect(map(stream, f))`; on arrays: `collect(map(batch(stream, 100), g))` | No implicit chunks |
| `mapInputArrayEffect` | const | `package` | `collect(mapOp(batch(stream, 100), g))` |  |
| `mapEnd` | const | `platform` | `const out = f(await use(collect(stream)))` |  |
| `mapEffectEnd` | const | `core` | `const out = await use(next(await use(collect(stream))))` |  |
| `mapEffect` | const | `core` | `const out = await use(next(await use(collect(stream))))` |  |
| `mapError` | const | `core` | `mapError(consume(stream), (e) => new ImportFailed({ cause: e }))` | Core `mapError` on the consuming op |
| `mapLeftover` | const | `not-needed` | Nothing to write; there are no leftovers |  |
| `take` | const | `platform` | `const out: T[] = []; for await (const x of stream) { out.push(x); if (out.length === n) break; }` | See note on `take(n)` |
| `flatMap` | const | `platform` | Sequential code on one iterator: `const it = stream[Symbol.asyncIterator](); const header = (await it.next()).value; for await (const row of { [Symbol.asyncIterator]: () => it }) handle(header, row);` | Name banned (CC-08); the need is "read a bit, then decide" |
| `reduceWhile` | const | `platform` | `let acc = init; for await (const x of stream) { if (!cont(acc)) break; acc = step(acc, x); }` |  |
| `reduceWhileEffect` | const | `platform` | `let acc = init; for await (const x of stream) { if (!cont(acc)) break; acc = await use(step(acc, x)); }` |  |
| `reduceWhileArray` | const | `platform` | `let acc = init; for await (const x of stream) { if (!cont(acc)) break; acc = step(acc, x); }` | No chunks |
| `reduceWhileArrayEffect` | const | `platform` | `let acc = init; for await (const x of stream) { if (!cont(acc)) break; acc = await use(step(acc, x)); }` | No chunks |
| `reduce` | const | `platform` | `let acc = init; for await (const x of stream) acc = step(acc, x);` |  |
| `reduceArray` | const | `platform` | `let acc = init; for await (const x of stream) acc = step(acc, x);` | No chunks |
| `reduceEffect` | const | `platform` | `let acc = init; for await (const x of stream) acc = await use(step(acc, x));` |  |
| `head` | const | `platform` | `let first: T \| undefined; for await (const x of stream) { first = x; break; }` | `undefined` replaces `None` |
| `last` | const | `platform` | `let last: T \| undefined; for await (const x of stream) last = x;` |  |
| `find` | const | `platform` | `let found: T \| undefined; for await (const x of stream) if (pred(x)) { found = x; break; }` |  |
| `findEffect` | const | `platform` | `let found: T \| undefined; for await (const x of stream) if (await use(check(x))) { found = x; break; }` |  |
| `sum` | const | `platform` | `let sum = 0; for await (const x of stream) sum += x;` |  |
| `count` | const | `platform` | `let count = 0; for await (const _ of stream) count++;` |  |
| `collect` | const | `package` | `const items = await use(collect(stream))`; outside an op: `await Array.fromAsync(stream)` | N-C08-05 |
| `takeWhile` | const | `platform` | `const out: T[] = []; for await (const x of stream) { if (!pred(x)) break; out.push(x); }` |  |
| `takeWhileFilter` | const | `platform` | `const out: U[] = []; for await (const x of stream) { const y = pick(x); if (y === undefined) break; out.push(y); }` |  |
| `takeWhileEffect` | const | `platform` | `const out: T[] = []; for await (const x of stream) { if (!(await use(check(x)))) break; out.push(x); }` |  |
| `takeWhileFilterEffect` | const | `platform` | `const out: U[] = []; for await (const x of stream) { const y = await use(pick(x)); if (y === undefined) break; out.push(y); }` |  |
| `takeUntil` | const | `platform` | `const out: T[] = []; for await (const x of stream) { out.push(x); if (pred(x)) break; }` |  |
| `takeUntilEffect` | const | `platform` | `const out: T[] = []; for await (const x of stream) { out.push(x); if (await use(check(x))) break; }` |  |
| `forEach` | const | `package` | `await use(forEach(stream, (x) => save(x)))` | N-C08-05; the callback may return an op |
| `forEachArray` | const | `package` | `await use(forEach(batch(stream, 100), (xs) => saveMany(xs)))` | `batch` stream operator, N-C08-05 |
| `forEachWhile` | const | `platform` | `for await (const x of stream) { if (!(await use(handle(x)))) break; }` |  |
| `forEachWhileArray` | const | `platform` | `for await (const xs of batch(stream, 100)) { if (!(await use(handleMany(xs)))) break; }` |  |
| `unwrap` | const | `core` | `const consume = await use(chooseConsumer); const out = await use(consume(stream));` |  |
| `summarized` | const | `platform` | `const before = now(); const out = await use(collect(stream)); const took = now() - before;` | Ambient `now()` (CC-04) |
| `withDuration` | const | `platform` | `const t0 = now(); const out = await use(collect(stream)); return [out, now() - t0] as const;` |  |
| `timed` | const | `platform` | `const t0 = now(); await use(drain(stream)); const ms = now() - t0;` |  |
| `provideContext` | const | `core` | `provide(consume(stream), { db, log })` | Core `provide` on the consuming op |
| `provideService` | const | `core` | `provide(consume(stream), { db })` |  |
| `orElse` | const | `core` | `orElse(consume(stream), () => fallbackOp)` |  |
| `catchCause` | const | `core` | `const o = await settle(consume(stream)); if (o.kind !== "ok") …` | Four-way outcome instead of a Cause (B-04) |
| `catch` | re-export | `core` | `recover(consume(stream), { TooLarge: () => 0 })` |  |
| `onExit` | const | `core` | `const o = await settle(consume(stream)); audit(o.kind);` |  |
| `ensuring` | const | `platform` | `try { return await use(consume(stream)); } finally { await cleanup(); }`, or `await using` for a disposable |  |

## You already have this

Eighty exports to describe the body of a `for await` loop without writing one.

**The concept is gone; write this instead** (`not-needed`, 13)

- `Sink.End` → Nothing to write; the consumer's return value is the result, there are no leftovers
- `Sink.SinkUnify` → Nothing to write; no unification hooks (DL-02)
- `Sink.SinkUnifyIgnore` → Nothing to write; no unification hooks (DL-02)
- `Sink.Sink` (namespace) → Nothing to write; `ValueOf<typeof consume>` (N-C08-03) on the op if a type must be extracted
- `Sink.isSink` → `typeof consume === "function"`
- `Sink.fromChannel` → Nothing to write; there is no Channel layer under streams (see Channel)
- `Sink.toChannel` → Nothing to write; there is no Channel layer under streams
- `Sink.make` (namespace) → Nothing to write; the consumer's signature is its type
- `Sink.succeed` → Nothing to write; a value you already have needs no consumer: `const result = 42`
- `Sink.sync` → `const result = compute()`
- `Sink.suspend` → Nothing to write; a function is already lazy: `const consume = (src) => …`
- `Sink.ignoreLeftover` → Nothing to write; there are no leftovers. `break` stops the source
- `Sink.mapLeftover` → Nothing to write; there are no leftovers

**The platform already does it** (`platform`, 42)

- `Sink.fromWritableStream` → `await readable.pipeTo(writable, { signal })`
- `Sink.fromTransform` → `readable.pipeThrough(transform).pipeTo(writable, { signal })`
- `Sink.make` (const) → `const consume = (src: AsyncIterable<T>) => op()(async () => { let n = 0; for await (const x of src) n += size(x); return n; })`
- `Sink.failCause` → `throw new Error("bug")` (a defect, DL-27)
- `Sink.failCauseSync` → `throw makeDefect()`
- `Sink.die` → `throw new Error("unreachable")`
- `Sink.never` → `await new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason)))`
- `Sink.fold` → `let acc = init; for await (const x of stream) acc = step(acc, x);`
- `Sink.foldArray` → `let acc = init; for await (const x of stream) acc = step(acc, x);`
- `Sink.foldUntil` → `let acc = init; for await (const x of stream) { acc = step(acc, x); if (done(acc)) break; }`
- `Sink.every` → `let all = true; for await (const x of stream) if (!pred(x)) { all = false; break; }`
- `Sink.some` → `let any = false; for await (const x of stream) if (pred(x)) { any = true; break; }`
- `Sink.map` → `const out = f(await use(collect(stream)))`
- `Sink.as` → `await use(drain(stream)); const out = value;`
- `Sink.mapEnd` → `const out = f(await use(collect(stream)))`
- `Sink.take` → `const out: T[] = []; for await (const x of stream) { out.push(x); if (out.length === n) break; }`
- `Sink.flatMap` → Sequential code on one iterator: `const it = stream[Symbol.asyncIterator](); const header = (await it.next()).value; for await (const row of { [Symbol.asyncIterator]: () => it }) handle(header, row);`
- `Sink.reduceWhile` → `let acc = init; for await (const x of stream) { if (!cont(acc)) break; acc = step(acc, x); }`
- `Sink.reduceWhileEffect` → `let acc = init; for await (const x of stream) { if (!cont(acc)) break; acc = await use(step(acc, x)); }`
- `Sink.reduceWhileArray` → `let acc = init; for await (const x of stream) { if (!cont(acc)) break; acc = step(acc, x); }`
- `Sink.reduceWhileArrayEffect` → `let acc = init; for await (const x of stream) { if (!cont(acc)) break; acc = await use(step(acc, x)); }`
- `Sink.reduce` → `let acc = init; for await (const x of stream) acc = step(acc, x);`
- `Sink.reduceArray` → `let acc = init; for await (const x of stream) acc = step(acc, x);`
- `Sink.reduceEffect` → `let acc = init; for await (const x of stream) acc = await use(step(acc, x));`
- `Sink.head` → `let first: T | undefined; for await (const x of stream) { first = x; break; }`
- `Sink.last` → `let last: T | undefined; for await (const x of stream) last = x;`
- `Sink.find` → `let found: T | undefined; for await (const x of stream) if (pred(x)) { found = x; break; }`
- `Sink.findEffect` → `let found: T | undefined; for await (const x of stream) if (await use(check(x))) { found = x; break; }`
- `Sink.sum` → `let sum = 0; for await (const x of stream) sum += x;`
- `Sink.count` → `let count = 0; for await (const _ of stream) count++;`
- `Sink.takeWhile` → `const out: T[] = []; for await (const x of stream) { if (!pred(x)) break; out.push(x); }`
- `Sink.takeWhileFilter` → `const out: U[] = []; for await (const x of stream) { const y = pick(x); if (y === undefined) break; out.push(y); }`
- `Sink.takeWhileEffect` → `const out: T[] = []; for await (const x of stream) { if (!(await use(check(x)))) break; out.push(x); }`
- `Sink.takeWhileFilterEffect` → `const out: U[] = []; for await (const x of stream) { const y = await use(pick(x)); if (y === undefined) break; out.push(y); }`
- `Sink.takeUntil` → `const out: T[] = []; for await (const x of stream) { out.push(x); if (pred(x)) break; }`
- `Sink.takeUntilEffect` → `const out: T[] = []; for await (const x of stream) { out.push(x); if (await use(check(x))) break; }`
- `Sink.forEachWhile` → `for await (const x of stream) { if (!(await use(handle(x)))) break; }`
- `Sink.forEachWhileArray` → `for await (const xs of batch(stream, 100)) { if (!(await use(handleMany(xs)))) break; }`
- `Sink.summarized` → `const before = now(); const out = await use(collect(stream)); const took = now() - before;`
- `Sink.withDuration` → `const t0 = now(); const out = await use(collect(stream)); return [out, now() - t0] as const;`
- `Sink.timed` → `const t0 = now(); await use(drain(stream)); const ms = now() - t0;`
- `Sink.ensuring` → `try { return await use(consume(stream)); } finally { await cleanup(); }`, or `await using` for a disposable

## Use these instead

A reified consumer type with leftovers, so that loops can be composed instead of written. The loop is four lines.

- Nothing to install: `for await (const x of stream)`, `Array.fromAsync(stream)`, `readable.pipeTo(writable, { signal })`, `WritableStream`
- [streaming-iterables](https://www.npmjs.com/package/streaming-iterables): `collect`, `reduce`, `take`, `batch`, `parallelMap` over async iterables. Fits because: plain functions on the platform iteration protocol, usable until `@better-effect/stream` ships; no runtime, MIT.
- [iter-tools-es](https://www.npmjs.com/package/iter-tools-es): a wide set of sync and async iterable helpers (`asyncTake`, `asyncReduce`, `asyncTakeWhile`). Fits because: works on any `AsyncIterable`, tree-shakeable, MIT.

## Notes and gaps

- G1 parity row "Stream, Sink → async iterables + Web Streams + a small operator set", smaller by design. There is no Sink type: a consumer is either one of the three terminal operators pinned in N-C08-05 (`collect`, `forEach`, `drain`, each returning an `Op`) or a `for await` loop inside an op body.
- Folds, searches and early exits are loops. `break` (or `return`) in a `for await` calls the iterator's `return()`, which is how the source learns to stop; that replaces leftovers and "take" semantics. The op's `signal` cancels a slow source (CC-02).
- No chunks (see the Chunk module): elements arrive one at a time, so every `…Array` variant collapses into its element-wise sibling. Use the `batch` stream operator of N-C08-05 when you want arrays.
- Typed failure of the consuming op is ordinary: `return fail(new TooLarge())` inside the op that runs the loop. How a failure raised by the source is typed remains Q-C08-10.
- Observation for the Stream batch (not a new proposal here): the N-C08-05 operator list has `takeUntil(signal)` but no `take(n)` / `takeWhile(pred)`. The loop form below works today; whether those two join the operator set should be decided with the Stream module.
- Sketch (example only): `const total = op<{ errors: TooLarge }>('total')(async ({ fail }) => { let bytes = 0; for await (const chunk of body) { bytes += chunk.byteLength; if (bytes > LIMIT) return fail(new TooLarge()); } return bytes; });`

---
<!-- file: api/packages/effect/StandardSchema.md -->

# packages/effect/StandardSchema → better-effect

Upstream purpose: Type declarations of the Standard Schema family copied into the library: the base typed interface, the validation interface (v1) and the JSON Schema interface, each with its namespace of helper types.

Module disposition: standard → the Standard Schema specification itself: `import type { StandardSchemaV1 } from "@standard-schema/spec"`; `@better-effect/schema` consumes it directly

Package fate: see package summary

## Exports (6)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `StandardTypedV1` | interface | `standard` | `import type { StandardTypedV1 } from "@standard-schema/spec"` |  |
| `StandardTypedV1` | namespace | `standard` | `StandardTypedV1.InferInput<typeof schema>` / `StandardTypedV1.InferOutput<typeof schema>` |  |
| `StandardSchemaV1` | interface | `standard` | `import type { StandardSchemaV1 } from "@standard-schema/spec"`; a function taking any validator: `(schema: StandardSchemaV1<unknown, User>) => …` |  |
| `StandardSchemaV1` | namespace | `standard` | `StandardSchemaV1.InferOutput<typeof schema>`, `StandardSchemaV1.Issue`, `StandardSchemaV1.Result<T>` |  |
| `StandardJSONSchemaV1` | interface | `standard` | `import type { StandardJSONSchemaV1 } from "@standard-schema/spec"`; call `schema["~standard"].jsonSchema.input({ target: "draft-2020-12" })` |  |
| `StandardJSONSchemaV1` | namespace | `standard` | `StandardJSONSchemaV1.Target`, `StandardJSONSchemaV1.Options` from the spec package |  |

## You already have this

A copy of a spec whose whole point is that nobody needs their own copy.

**An open standard covers it** (`standard`, 6)

- `StandardSchema.StandardTypedV1` (interface) → `import type { StandardTypedV1 } from "@standard-schema/spec"`
- `StandardSchema.StandardTypedV1` (namespace) → `StandardTypedV1.InferInput<typeof schema>` / `StandardTypedV1.InferOutput<typeof schema>`
- `StandardSchema.StandardSchemaV1` (interface) → `import type { StandardSchemaV1 } from "@standard-schema/spec"`; a function taking any validator: `(schema: StandardSchemaV1<unknown, User>) => …`
- `StandardSchema.StandardSchemaV1` (namespace) → `StandardSchemaV1.InferOutput<typeof schema>`, `StandardSchemaV1.Issue`, `StandardSchemaV1.Result<T>`
- `StandardSchema.StandardJSONSchemaV1` (interface) → `import type { StandardJSONSchemaV1 } from "@standard-schema/spec"`; call `schema["~standard"].jsonSchema.input({ target: "draft-2020-12" })`
- `StandardSchema.StandardJSONSchemaV1` (namespace) → `StandardJSONSchemaV1.Target`, `StandardJSONSchemaV1.Options` from the spec package

## Use these instead

The types of an interoperability standard, re-exported under a house name. The standard publishes them itself.

- [@standard-schema/spec](https://www.npmjs.com/package/@standard-schema/spec): the official type-only package for `StandardSchemaV1`, `StandardTypedV1` and `StandardJSONSchemaV1`. Fits because: types only, zero runtime; this is the contract `@better-effect/schema` is built on (DL-03), MIT.
- [@standard-schema/utils](https://www.npmjs.com/package/@standard-schema/utils): `getDotPath(issue)` and a ready-made `SchemaError` for Standard Schema issues. Fits because: tiny helpers over the same contract, no validator lock-in, MIT.
- [zod](https://www.npmjs.com/package/zod): one of many validators that implement the contract (also Valibot, ArkType). Fits because: any compliant validator works with `decode(schema)`; the choice stays with the application, MIT.

## Notes and gaps

- G1 parity row "Schema → Standard Schema v1 recipe" and G2 3.2 ("Validation: Standard Schema v1 `~standard.validate`"). `@better-effect/schema` depends on the spec types only (types are erased, so C-04's zero-dependency rule for core is untouched).
- The spec recommends copying the interface or importing the type-only package; `@better-effect/schema` should import it (one source of truth) and re-export nothing.
- JSON Schema: the Standard JSON Schema interface (`~standard.jsonSchema.input(…)` / `.output(…)`) is what recipes such as OpenAPI generators should read; see Q-C11-08 in the Schema module for whether `@better-effect/schema` wraps it.

---
<!-- file: api/packages/effect/Stdio.md -->

# packages/effect/Stdio → better-effect

Upstream purpose: Process standard I/O as a replaceable service: command-line arguments, stdin as a byte stream, stdout and stderr as sinks, terminal detection flags, and a test layer with in-memory defaults.

Module disposition: platform → `process.argv`, `process.stdin` / `stdout` / `stderr` (as Web Streams via `Readable.toWeb` / `Writable.toWeb`), `isTTY`; a small I/O port in `deps` when it must be faked

Package fate: see package summary

## Exports (6)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `TypeId` | type | `not-needed` | Nothing to write; no runtime type-id brands |  |
| `TypeId` | const | `not-needed` | Nothing to write; no runtime type-id brands |  |
| `Stdio` | interface | `platform` | `process.argv.slice(2)`, `process.stdin`, `process.stdout`, `process.stderr`, `process.stdout.isTTY` | As a dep: `type Io = { args: readonly string[]; out(s: string): void; err(s: string): void }` |
| `Stdio` | const | `not-needed` | A field in the op's declared deps: `deps: { io: Io }` (CC-03) | No service tags |
| `make` | const | `platform` | `wire({ io: () => ({ args: process.argv.slice(2), out: (s: string) => void process.stdout.write(s), err: (s: string) => void process.stderr.write(s) }) })` |  |
| `layerTest` | const | `not-needed` | A plain fake: `const io = { args: [], out: (s: string) => void lines.push(s), err: () => {} }` passed to `run(op, { io })` | Fakes are plain objects (G1 Testing row) |

## You already have this

Standard input, standard output and standard error, now with a service tag. They were already standard.

**The concept is gone; write this instead** (`not-needed`, 4)

- `Stdio.TypeId` (type) → Nothing to write; no runtime type-id brands
- `Stdio.TypeId` (const) → Nothing to write; no runtime type-id brands
- `Stdio.Stdio` (const) → A field in the op's declared deps: `deps: { io: Io }` (CC-03)
- `Stdio.layerTest` → A plain fake: `const io = { args: [], out: (s: string) => void lines.push(s), err: () => {} }` passed to `run(op, { io })`

**The platform already does it** (`platform`, 2)

- `Stdio.Stdio` (interface) → `process.argv.slice(2)`, `process.stdin`, `process.stdout`, `process.stderr`, `process.stdout.isTTY`
- `Stdio.make` → `wire({ io: () => ({ args: process.argv.slice(2), out: (s: string) => void process.stdout.write(s), err: (s: string) => void process.stderr.write(s) }) })`

## Use these instead

Three file descriptors behind a dependency-injection key. `process.stdout.write` is still there.

- Nothing to install: `process.argv.slice(2)`, `process.stdin`, `process.stdout`, `process.stderr`, `.isTTY`, `node:util` `parseArgs`; Deno: `Deno.args`, `Deno.stdin.readable`
- [get-stdin](https://www.npmjs.com/package/get-stdin): read all of stdin as a string or buffer in one call. Fits because: one Promise-returning function; lift with `airlock` if needed, MIT.

## Notes and gaps

- Platform first (PT-31). CLI entry points read `process.argv` and write to `process.stdout`; the `runMain` proposal of the process-main recipe (`airlocks/main.ts`) covers signals and exit codes.
- Stream forms: `Readable.toWeb(process.stdin)` gives a `ReadableStream<Uint8Array>` and `Writable.toWeb(process.stdout)` a `WritableStream`, which is what `@better-effect/stream` operators accept (G2 3.2).
- Testability: an op that prints declares a port (`deps: { out: (line: string) => void }`); `wire()` binds it to `process.stdout.write`, tests pass an array-backed fake. No test layer is needed.
- Sketch (example only): `const lines: string[] = []; await run(report, { out: (l: string) => { lines.push(l); } });`
