# Conversion bundle C10-effect-core-03 (C10-effect-core-03 (R6 ledger fixes 29 Nov))


---
<!-- file: api/packages/effect/LogLevel.md -->

# packages/effect/LogLevel → better-effect

Upstream purpose: The list of log severities (plus the two filter-only values "All" and "None"), an ordering over them, comparison helpers and a check of whether a level passes the currently configured minimum.

Module disposition: standard → OpenTelemetry `SeverityNumber` (Logs data model), or the level names of the application's logger

Package fate: see package summary

## Exports (11)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `LogLevel` | type | `standard` | `type Level = 'trace' \| 'debug' \| 'info' \| 'warn' \| 'error' \| 'fatal'`, or `SeverityNumber` from `@opentelemetry/api-logs` | Your logger already has this type; reuse it |
| `Severity` | type | `standard` | `SeverityNumber` (OTel), or the same `Level` union | Without `All`/`None` there is only one type |
| `values` | const | `platform` | `const levels = ['trace', 'debug', 'info', 'warn', 'error', 'fatal'] as const` | `typeof levels[number]` gives the union back |
| `Order` | const | `platform` | `(a: Level, b: Level) => rank[a] - rank[b]` | A comparator for `toSorted` |
| `Equivalence` | const | `platform` | `a === b` | Strings |
| `getOrdinal` | const | `standard` | `rank[level]`, or the `SeverityNumber` value itself | OTel numbers are the ordinal |
| `isGreaterThan` | const | `platform` | `rank[a] > rank[b]` | Operator |
| `isGreaterThanOrEqualTo` | const | `platform` | `rank[a] >= rank[b]` | Operator |
| `isLessThan` | const | `platform` | `rank[a] < rank[b]` | Operator |
| `isLessThanOrEqualTo` | const | `platform` | `rank[a] <= rank[b]` | Operator |
| `isEnabled` | const | `not-needed` | `deps.log.isLevelEnabled('debug')` (logger's own check), or `rank[level] >= rank[deps.config.logLevel]` | No ambient minimum-level reference; the threshold belongs to the logger in deps |

## You already have this

Eight strings and a comparator, promoted to a module.

**The platform already does it** (`platform`, 7)

- `LogLevel.values` → `const levels = ['trace', 'debug', 'info', 'warn', 'error', 'fatal'] as const`
- `LogLevel.Order` → `(a: Level, b: Level) => rank[a] - rank[b]`
- `LogLevel.Equivalence` → `a === b`
- `LogLevel.isGreaterThan` → `rank[a] > rank[b]`
- `LogLevel.isGreaterThanOrEqualTo` → `rank[a] >= rank[b]`
- `LogLevel.isLessThan` → `rank[a] < rank[b]`
- `LogLevel.isLessThanOrEqualTo` → `rank[a] <= rank[b]`

**A standard already covers it** (`standard`, 3)

- `LogLevel.LogLevel` → `type Level = 'trace' | 'debug' | 'info' | 'warn' | 'error' | 'fatal'`, or `SeverityNumber` from `@opentelemetry/api-logs`
- `LogLevel.Severity` → `SeverityNumber` (OTel), or the same `Level` union
- `LogLevel.getOrdinal` → `rank[level]`, or the `SeverityNumber` value itself

**The concept is gone; write this instead** (`not-needed`, 1)

- `LogLevel.isEnabled` → `deps.log.isLevelEnabled('debug')` (logger's own check), or `rank[level] >= rank[deps.config.logLevel]`

## Use these instead

Log levels were standardised a while ago; the numbers even sort by themselves.

- Nothing to install: a string union and a rank table: `const rank = { trace: 1, debug: 5, info: 9, warn: 13, error: 17, fatal: 21 } as const`
- [@opentelemetry/api-logs](https://www.npmjs.com/package/@opentelemetry/api-logs): `SeverityNumber` and the Logs API. Fits because: the same numbers every OTel backend understands (CC-07)
- [pino](https://www.npmjs.com/package/pino): structured JSON logger with levels. Fits because: levels are plain numbers on a plain object you put in deps

## Notes and gaps

- better-effect has no logger (CC-07, G1 parity table), so it has no level type either. A level is whatever the application's logger or OTel Logs says it is. The mapping to OTel is fixed by the Logs data model: TRACE 1, DEBUG 5, INFO 9, WARN 13, ERROR 17, FATAL 21.
- Upstream's `All` and `None` are not severities; they are filter settings. With numbers they are `minLevel = 0` and `minLevel = Infinity`.
- `isEnabled` reads an ambient fiber reference (the minimum level). There are no ambient references besides `signal`, `now` and `sleep` (G2 5.2); the threshold lives in the logger object in `deps`. See Q-C09-06 for the "ambient logger" question raised in the previous batch.

---
<!-- file: api/packages/effect/ManagedRuntime.md -->

# packages/effect/ManagedRuntime → better-effect

Upstream purpose: A long-lived runtime built once from a layer: it builds the services lazily on first use, runs any number of effects against them (as promise, sync, exit or fiber) and disposes the layer's resources on request.

Module disposition: package → `@better-effect/wire` `wire({…}, { onBuildFailure: 'keep' })` plus `run(op, unwrap(await run(app)))` (B-05, RT-04)

Package fate: see package summary

## Exports (4)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `isManagedRuntime` | const | `not-needed` | `typeof app === 'function'`; in practice nothing, because you created it one line above | No runtime type-id brands |
| `ManagedRuntime` | namespace | `platform` | `type AppDeps = Awaited<ReturnType<typeof app>>` | Upstream's helpers extract the services and error types; plain utility types do it here |
| `ManagedRuntime` | interface | `package` | `const app = wire({ … }, { onBuildFailure: 'keep' })` then `run(op, unwrap(await run(app)), { signal })` | The "runtime" is a function returning deps; `run` is the one way to execute (DL-04) |
| `make` | const | `package` | `const app = wire({ config: () => config(AppConfig, envSource(process.env)), db: ({ config }: { config: Config }) => openDb(config.url) }, { onBuildFailure: 'keep' })` | Built on first call, kept while warm, not retried after a failed build because the migrated `wire` sets `{ onBuildFailure: 'keep' }` (RT-04) |

## You already have this

A runtime you have to manage, for a language that already has one.

**The platform already does it** (`platform`, 1)

- `ManagedRuntime.ManagedRuntime` → `type AppDeps = Awaited<ReturnType<typeof app>>`

**The concept is gone; write this instead** (`not-needed`, 1)

- `ManagedRuntime.isManagedRuntime` → `typeof app === 'function'`; in practice nothing, because you created it one line above

## Notes and gaps

- This is the R3 mapping row verbatim: `const app = wire({ … }, { onBuildFailure: 'keep' })` at module level, and the handler does `unwrap(await run(routeWebhook(event), unwrap(await run(app))))`. The deps object is built on the first call, shared while the container is warm, and a failed build is retried on the next call (B-05).
- Upstream's runtime object carries eight run methods (promise, promise-exit, sync, sync-exit, fork, callback and two more). better-effect has `run`; both take the deps as an argument, so there is nothing to "manage".
- Disposal: the deps object from `wire` is `AsyncDisposable`. A process entry point uses `await using app = wire({…})` or the `runMain` proposal from the page batches (the process-main recipe (`airlocks/main.ts`)); a warm container never disposes. With the N-C09-05 handle, `getDeps.invalidate()` disposes and rebuilds.
- Typed build errors (`ER` on the upstream type) depend on Q-C09-04 (can a `wire` factory fail with typed errors); nothing new is asked here.

---
<!-- file: api/packages/effect/Match.md -->

# packages/effect/Match → better-effect

Upstream purpose: A pattern-matching builder: start a matcher for a type or a value, add cases by predicate, literal, discriminator field or `_tag`, then finish with an exhaustive check, a fallback, or an Option/Result of the match.

Module disposition: platform → `switch` on the discriminant with a `satisfies never` default (TypeScript narrowing); `recover` in `@better-effect/core` for tagged errors

Package fate: see package summary

## Exports (50)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `ValueFlavor` | type | `not-needed` | Nothing to write; a `switch` has no flavours | Phantom type that tells the two builder kinds apart |
| `Matcher` | type | `not-needed` | `(x: Shape) => number` (the function containing the `switch`) | No builder object |
| `TypeMatcher` | interface | `not-needed` | `(x: Shape) => number` | A matcher "for a type" is a function |
| `ValueMatcher` | interface | `not-needed` | The `switch (x.name) { … }` statement itself | A matcher "for a value" is the statement applied to it |
| `Case` | type | `not-needed` | `case 'Circle':` | Language syntax |
| `When` | interface | `not-needed` | `case 'Circle':` or `if (pred(x))` | Language syntax |
| `Not` | interface | `not-needed` | `if (!pred(x))`, or the `default:` branch | Language syntax |
| `type` | const | `platform` | `const area = (s: Shape): number => { switch (s.kind) { … } }` | Declare a function |
| `fn` | const | `platform` | `function area(s: Shape, unit: Unit): number { switch (s.kind) { … } }` | Extra arguments are ordinary parameters |
| `value` | const | `platform` | `switch (shape.name) { … }` inline, or call the function | Statement |
| `valueTags` | const | `platform` | `({ Circle: (c) => …, Rect: (r) => … } satisfies Handlers<Shape>)[s.kind](s as never)`, or a `switch` | Handler record typed with a mapped type is exhaustive |
| `typeTags` | const | `platform` | `const handlers: { [K in Shape['kind']]: (s: Extract<Shape, { kind: K }>) => number } = { … }` | Same record, declared once |
| `withReturnType` | const | `platform` | Annotate the function: `(s: Shape): number => …` | Return type annotation |
| `when` | const | `platform` | `if (x.age >= 18 && x.role === 'admin') return …` | Object patterns become conditions |
| `whenOr` | const | `platform` | `case 'a': case 'b': return …` or `if (p(x) \|\| q(x))` | Fall-through cases |
| `whenAnd` | const | `platform` | `if (p(x) && q(x)) return …` | Operator |
| `whenFilter` | const | `platform` | `const user = parseUser(x); if (user !== undefined) return greet(user)` | A filter is a function returning the narrowed value or `undefined` (see Filter) |
| `discriminator` | const | `platform` | `switch (x.type) { case 'A': … }` | Any literal field narrows a union |
| `discriminatorStartsWith` | const | `platform` | `if (x.type.startsWith('user.')) …` | Add a one-line type guard if the branch must narrow a template-literal union |
| `discriminators` | const | `platform` | `switch (x.type) { case 'A': …; case 'B': … }` | Partial switch |
| `discriminatorsExhaustive` | const | `platform` | `switch (x.type) { …; default: return x satisfies never }` | Exhaustive switch |
| `tag` | const | `platform` | `switch (x.kind) { case 'Circle': … }` | Same with the `kind` field |
| `tagStartsWith` | const | `platform` | `if (x.name.startsWith('Http')) …` | String method |
| `tags` | const | `platform` | `switch (x.name) { case 'A': …; case 'B': … }` | Partial switch; for errors `recover(op, { A: …, B: … })` |
| `tagsExhaustive` | const | `platform` | `switch (x.name) { …; default: return x satisfies never }` | For errors: `recover` with every tag handled gives `E = never` |
| `literals` | const | `platform` | `switch (status) { case 'open': …; case 'closed': … }` | A literal union is its own discriminant |
| `literalsExhaustive` | const | `platform` | `switch (status) { …; default: return status satisfies never }` | Exhaustive switch |
| `not` | const | `platform` | `if (x !== 'idle') return …` | Operator |
| `nonEmptyString` | const | `platform` | `typeof x === 'string' && x.length > 0` | Expression |
| `is` | const | `platform` | `x === 'a' \|\| x === 'b'` or `['a', 'b'].includes(x)` | Expression |
| `string` | const | `platform` | `typeof x === 'string'` | `typeof` |
| `number` | const | `platform` | `typeof x === 'number'` | `typeof` |
| `any` | const | `platform` | `default:` or `true` | Catch-all branch |
| `defined` | const | `platform` | `x != null` | Loose inequality covers `null` and `undefined` |
| `boolean` | const | `platform` | `typeof x === 'boolean'` | `typeof` |
| `undefined` | re-export | `platform` | `x === undefined` | Operator |
| `null` | re-export | `platform` | `x === null` | Operator |
| `bigint` | const | `platform` | `typeof x === 'bigint'` | `typeof` |
| `symbol` | const | `platform` | `typeof x === 'symbol'` | `typeof` |
| `date` | const | `platform` | `x instanceof Date` | `instanceof` |
| `record` | const | `platform` | `typeof x === 'object' && x !== null && !Array.isArray(x)` | Expression |
| `instanceOf` | const | `platform` | `x instanceof HttpError` | `instanceof` narrows |
| `instanceOfUnsafe` | const | `platform` | `x instanceof HttpError` | Same; the "unsafe" variant only differs in how upstream types the result |
| `orElse` | const | `platform` | `default: return fallback(x)` | Default branch |
| `orElseAbsurd` | const | `platform` | `default: throw new Error('unreachable: ' + String(x))` | A defect (DL-27) |
| `result` | const | `platform` | `default: return undefined` and let the caller branch; or return `Result` with `ok(v)` / `err(x)` from `@better-effect/core` | No Either-style finisher |
| `option` | const | `platform` | `default: return undefined` | No Option type |
| `exhaustive` | const | `platform` | `default: return x satisfies never` | The compile error points at this line when a case is missing |
| `SafeRefinement` | interface | `platform` | `(x: unknown) => x is T` | A type guard |
| `Types` | namespace | `not-needed` | Nothing to write; TypeScript's control-flow narrowing computes the remaining cases | Type-level machinery that tracks which cases are left |

## You already have this

A fluent builder for the `switch` statement, which was not previously known to need one.

**The platform already does it** (`platform`, 42)

- `Match.type` → `const area = (s: Shape): number => { switch (s.kind) { … } }`
- `Match.fn` → `function area(s: Shape, unit: Unit): number { switch (s.kind) { … } }`
- `Match.value` → `switch (shape.name) { … }` inline, or call the function
- `Match.valueTags` → `({ Circle: (c) => …, Rect: (r) => … } satisfies Handlers<Shape>)[s.kind](s as never)`, or a `switch`
- `Match.typeTags` → `const handlers: { [K in Shape['kind']]: (s: Extract<Shape, { kind: K }>) => number } = { … }`
- `Match.withReturnType` → Annotate the function: `(s: Shape): number => …`
- `Match.when` → `if (x.age >= 18 && x.role === 'admin') return …`
- `Match.whenOr` → `case 'a': case 'b': return …` or `if (p(x) || q(x))`
- `Match.whenAnd` → `if (p(x) && q(x)) return …`
- `Match.whenFilter` → `const user = parseUser(x); if (user !== undefined) return greet(user)`
- `Match.discriminator` → `switch (x.type) { case 'A': … }`
- `Match.discriminatorStartsWith` → `if (x.type.startsWith('user.')) …`
- `Match.discriminators` → `switch (x.type) { case 'A': …; case 'B': … }`
- `Match.discriminatorsExhaustive` → `switch (x.type) { …; default: return x satisfies never }`
- `Match.tag` → `switch (x.kind) { case 'Circle': … }`
- `Match.tagStartsWith` → `if (x.name.startsWith('Http')) …`
- `Match.tags` → `switch (x.name) { case 'A': …; case 'B': … }`
- `Match.tagsExhaustive` → `switch (x.name) { …; default: return x satisfies never }`
- `Match.literals` → `switch (status) { case 'open': …; case 'closed': … }`
- `Match.literalsExhaustive` → `switch (status) { …; default: return status satisfies never }`
- `Match.not` → `if (x !== 'idle') return …`
- `Match.nonEmptyString` → `typeof x === 'string' && x.length > 0`
- `Match.is` → `x === 'a' || x === 'b'` or `['a', 'b'].includes(x)`
- `Match.string` → `typeof x === 'string'`
- `Match.number` → `typeof x === 'number'`
- `Match.any` → `default:` or `true`
- `Match.defined` → `x != null`
- `Match.boolean` → `typeof x === 'boolean'`
- `Match.undefined` → `x === undefined`
- `Match.null` → `x === null`
- `Match.bigint` → `typeof x === 'bigint'`
- `Match.symbol` → `typeof x === 'symbol'`
- `Match.date` → `x instanceof Date`
- `Match.record` → `typeof x === 'object' && x !== null && !Array.isArray(x)`
- `Match.instanceOf` → `x instanceof HttpError`
- `Match.instanceOfUnsafe` → `x instanceof HttpError`
- `Match.orElse` → `default: return fallback(x)`
- `Match.orElseAbsurd` → `default: throw new Error('unreachable: ' + String(x))`
- `Match.result` → `default: return undefined` and let the caller branch; or return `Result` with `ok(v)` / `err(x)` from `@better-effect/core`
- `Match.option` → `default: return undefined`
- `Match.exhaustive` → `default: return x satisfies never`
- `Match.SafeRefinement` → `(x: unknown) => x is T`

**The concept is gone; write this instead** (`not-needed`, 8)

- `Match.ValueFlavor` → Nothing to write; a `switch` has no flavours
- `Match.Matcher` → `(x: Shape) => number` (the function containing the `switch`)
- `Match.TypeMatcher` → `(x: Shape) => number`
- `Match.ValueMatcher` → The `switch (x.name) { … }` statement itself
- `Match.Case` → `case 'Circle':`
- `Match.When` → `case 'Circle':` or `if (pred(x))`
- `Match.Not` → `if (!pred(x))`, or the `default:` branch
- `Match.Types` → Nothing to write; TypeScript's control-flow narrowing computes the remaining cases

## Use these instead

Optional. TypeScript has checked exhaustiveness in `switch` since 2016.

- Nothing to install: `switch (x.name) { … default: x satisfies never }`, `if`/`typeof`/`instanceof` narrowing, a record of handlers `({ A: …, B: … })[x.name](x)`
- [ts-pattern](https://www.npmjs.com/package/ts-pattern): exhaustive pattern matching on nested shapes. Fits because: plain synchronous functions, no runtime, useful when the patterns are structural rather than one discriminant

## Notes and gaps

- The rule for the docs: one discriminant (`name`, `type`, `kind`) → `switch` with `default: return x satisfies never`. The compiler reports a missing case at the `satisfies` line, and the debugger steps through it like any other statement (QG-02).
- For tagged errors the equivalent already exists in `@better-effect/core`: `recover(op, { NotFound: …, DbError: … })` removes handled tags from `E` and is exhaustive when all are handled (G1 parity table). `@better-effect/lint` `exhaustive-recover` covers the lint side.
- Sketch (example only): `const area = (s: Shape): number => { switch (s.kind) { case 'Circle': return Math.PI * s.r ** 2; case 'Rect': return s.w * s.h; default: return s satisfies never; } }`.
- A handler-record form is the closest thing to upstream's `valueTags`/`typeTags`: `const handlers: { [K in Shape['kind']]: (s: Extract<Shape, { kind: K }>) => number } = { … }`. The mapped type makes it exhaustive.
- No Option or Result finishers: a non-matching path returns `undefined` or the function's declared fallback. The refinement constants (`Match.string`, `Match.number`, …) are `typeof` checks.

---
<!-- file: api/packages/effect/Metric.md -->

# packages/effect/Metric → better-effect

Upstream purpose: Upstream's own metrics system: counters, gauges, histograms, summaries and frequency tables that are updated from effects, tagged with attributes taken from the fiber context, kept in a registry that can be snapshotted, plus optional metrics about the fiber runtime itself.

Module disposition: standard → OpenTelemetry Metrics API (`metrics.getMeter(name).createCounter(…)` and friends) called directly (CC-07, ST-16)

Package fate: see package summary

## Exports (48)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Metric` | interface | `standard` | An OTel instrument: `Counter`, `UpDownCounter`, `Histogram`, `Gauge`, `ObservableGauge` from `@opentelemetry/api` | One type per instrument kind; no common wrapper |
| `Counter` | interface | `standard` | `const requests = meter.createCounter('http.requests')` (monotonic) or `meter.createUpDownCounter('queue.depth')` | OTel splits increment-only from up/down |
| `CounterState` | interface | `standard` | Read through the SDK: `InMemoryMetricExporter` data points (`{ value, attributes }`) | Instruments are write-only by design |
| `Frequency` | interface | `standard` | `const seen = meter.createCounter('events.seen'); seen.add(1, { kind })` | A frequency table is a counter with one attribute |
| `FrequencyState` | interface | `standard` | SDK data points, one per `kind` attribute value | Same |
| `Gauge` | interface | `standard` | `meter.createGauge('pool.size')` (sync) or `meter.createObservableGauge('heap.used')` (callback) | Both exist in the API |
| `GaugeState` | interface | `standard` | SDK data points | Same |
| `Histogram` | interface | `standard` | `const latency = meter.createHistogram('http.duration', { unit: 'ms' })` | Buckets are configured in the SDK (views) or by `advice` |
| `HistogramState` | interface | `standard` | SDK histogram data point: `{ buckets: { boundaries, counts }, count, sum, min, max }` | Same |
| `Summary` | interface | `standard` | `meter.createHistogram('http.duration', { unit: 'ms' })`; quantiles are computed by the backend | No summary instrument in the OTel API; `@prometheus-io/client` `Summary` if quantiles must be client-side |
| `SummaryState` | interface | `standard` | SDK histogram data point, or `await summary.get()` in `@prometheus-io/client` | Same |
| `Metric` | namespace | `not-needed` | Nothing to write; import the instrument types from `@opentelemetry/api` | Type helpers and hook interfaces of upstream's registry |
| `CurrentMetricAttributesKey` | const | `not-needed` | `counter.add(1, { tenant })` (attributes are an argument) | No ambient attribute reference |
| `CurrentMetricAttributes` | const | `not-needed` | `counter.add(1, { tenant })` | Same |
| `MetricRegistry` | type | `standard` | `MeterProvider` from `@opentelemetry/api` | The registry is the SDK's meter provider |
| `MetricRegistry` | const | `standard` | `metrics.getMeterProvider()`, or a `meter` passed in deps when tests need a fake | Global by OTel convention; injectable when wanted |
| `isMetric` | const | `not-needed` | Nothing to write; the instrument is a typed module-level constant | No runtime type-id brands |
| `counter` | const | `standard` | `const requests = metrics.getMeter('billing').createCounter('http.requests', { description, unit })` | Use `createUpDownCounter` where upstream's counter is not marked incremental |
| `gauge` | const | `standard` | `const size = meter.createGauge('pool.size')`; `size.record(n)` | Sync gauge |
| `frequency` | const | `standard` | `const seen = meter.createCounter('events.seen')`; `seen.add(1, { kind: event.kind })` | Counter with an attribute per value |
| `histogram` | const | `standard` | `const latency = meter.createHistogram('http.duration', { unit: 'ms', advice: { explicitBucketBoundaries: [5, 10, 25, 50, 100] } })` | Boundaries via `advice` or an SDK view |
| `summary` | const | `standard` | `meter.createHistogram('http.duration', { unit: 'ms' })` and quantiles in the backend | See note on summaries |
| `summaryWithTimestamp` | const | `standard` | `meter.createHistogram(…)`; the SDK timestamps each recording | Explicit observation timestamps are not part of the API |
| `timer` | const | `standard` | `const t0 = now(); …; latency.record(now() - t0, { route })` | A timer is a histogram in milliseconds; see Q-C08-05 for a monotonic reading |
| `value` | const | `standard` | In tests: `exporter.getMetrics()` on the SDK's `InMemoryMetricExporter` | Application code does not read instruments back |
| `modify` | const | `standard` | `upDown.add(delta, attrs)` | Relative change |
| `update` | const | `standard` | `counter.add(1, attrs)` / `gauge.record(v, attrs)` / `histogram.record(v, attrs)` | A synchronous call inside the op body; no effect to run |
| `Registration` | interface | `standard` | The `ObservableGauge` returned by `meter.createObservableGauge(name)` | Handle used to remove the callback |
| `remove` | const | `standard` | `observable.removeCallback(cb)`; synchronous instruments have no per-series removal | Series lifetime is the SDK's concern |
| `removeUnsafe` | const | `standard` | `observable.removeCallback(cb)` | Same |
| `registerUnsafe` | const | `standard` | `meter.createObservableGauge('queue.depth').addCallback((r) => r.observe(queue.size, { name }))` | Callback-backed gauge |
| `mapInput` | const | `platform` | `const recordBytes = (b: Uint8Array) => bytes.record(b.byteLength)` | A wrapper function |
| `withConstantInput` | const | `platform` | `const hit = () => requests.add(1)` | A wrapper function |
| `withAttributes` | const | `platform` | `const hit = (extra?: Attributes) => requests.add(1, { service: 'billing', ...extra })` | A closure over the fixed attributes |
| `snapshot` | const | `standard` | `await reader.collect()` on an SDK `MetricReader` | Collection is the SDK's job |
| `dump` | const | `standard` | `new ConsoleMetricExporter()` on a periodic reader during development | Same |
| `snapshotUnsafe` | const | `standard` | `await reader.collect()` | Same |
| `boundariesFromIterable` | const | `platform` | `[...new Set(values)].filter((v) => v > 0).toSorted((a, b) => a - b)` | An array of numbers |
| `linearBoundaries` | const | `platform` | `Array.from({ length: count }, (_, i) => start + i * width)` | An array of numbers |
| `exponentialBoundaries` | const | `platform` | `Array.from({ length: count }, (_, i) => start * factor ** i)` | Or the SDK's exponential histogram aggregation |
| `FiberRuntimeMetricsKey` | const | `not-needed` | Nothing to write; there are no fibers to count (DL-01) | Event-loop health comes from `perf_hooks.monitorEventLoopDelay()` or OTel runtime instrumentation |
| `FiberRuntimeMetricsService` | interface | `not-needed` | Nothing to write; there are no fibers to count (DL-01) | Same |
| `FiberRuntimeMetrics` | const | `not-needed` | Nothing to write; there are no fibers to count (DL-01) | Same |
| `FiberRuntimeMetricsImpl` | const | `not-needed` | Nothing to write; there are no fibers to count (DL-01) | Same |
| `enableRuntimeMetricsLayer` | const | `open` | Today: nothing to enable; spans from `traced` are the per-op signal. Q-C10-01 | Should `@better-effect/opentelemetry` emit per-op metrics (duration, failures by tag) automatically? R6: becomes `not-needed / standard` once ⚑ D-43 (recommended, not decided) is confirmed. |
| `disableRuntimeMetricsLayer` | const | `not-needed` | Nothing to write; nothing is collected unless you register an OTel SDK | Off is the default |
| `enableRuntimeMetrics` | const | `open` | Today: `latency.record(now() - t0, { op: 'charge' })` by hand, or spanmetrics in the collector. Q-C10-01 | Same question, per-op form (`traced(name, op, { metrics: true })`?) R6: becomes `not-needed / standard` once ⚑ D-43 (recommended, not decided) is confirmed. |
| `disableRuntimeMetrics` | const | `not-needed` | Nothing to write; nothing is collected unless you register an OTel SDK | Off is the default |

## You already have this

A metrics registry that has to be exported to the real metrics registry before anyone can read it.

**The platform already does it** (`platform`, 6)

- `Metric.mapInput` → `const recordBytes = (b: Uint8Array) => bytes.record(b.byteLength)`
- `Metric.withConstantInput` → `const hit = () => requests.add(1)`
- `Metric.withAttributes` → `const hit = (extra?: Attributes) => requests.add(1, { service: 'billing', ...extra })`
- `Metric.boundariesFromIterable` → `[...new Set(values)].filter((v) => v > 0).toSorted((a, b) => a - b)`
- `Metric.linearBoundaries` → `Array.from({ length: count }, (_, i) => start + i * width)`
- `Metric.exponentialBoundaries` → `Array.from({ length: count }, (_, i) => start * factor ** i)`

**A standard already covers it** (`standard`, 30)

- `Metric.Metric` → An OTel instrument: `Counter`, `UpDownCounter`, `Histogram`, `Gauge`, `ObservableGauge` from `@opentelemetry/api`
- `Metric.Counter` → `const requests = meter.createCounter('http.requests')` (monotonic) or `meter.createUpDownCounter('queue.depth')`
- `Metric.CounterState` → Read through the SDK: `InMemoryMetricExporter` data points (`{ value, attributes }`)
- `Metric.Frequency` → `const seen = meter.createCounter('events.seen'); seen.add(1, { kind })`
- `Metric.FrequencyState` → SDK data points, one per `kind` attribute value
- `Metric.Gauge` → `meter.createGauge('pool.size')` (sync) or `meter.createObservableGauge('heap.used')` (callback)
- `Metric.GaugeState` → SDK data points
- `Metric.Histogram` → `const latency = meter.createHistogram('http.duration', { unit: 'ms' })`
- `Metric.HistogramState` → SDK histogram data point: `{ buckets: { boundaries, counts }, count, sum, min, max }`
- `Metric.Summary` → `meter.createHistogram('http.duration', { unit: 'ms' })`; quantiles are computed by the backend
- `Metric.SummaryState` → SDK histogram data point, or `await summary.get()` in `@prometheus-io/client`
- `Metric.MetricRegistry` → `MeterProvider` from `@opentelemetry/api`
- `Metric.MetricRegistry` → `metrics.getMeterProvider()`, or a `meter` passed in deps when tests need a fake
- `Metric.counter` → `const requests = metrics.getMeter('billing').createCounter('http.requests', { description, unit })`
- `Metric.gauge` → `const size = meter.createGauge('pool.size')`; `size.record(n)`
- `Metric.frequency` → `const seen = meter.createCounter('events.seen')`; `seen.add(1, { kind: event.kind })`
- `Metric.histogram` → `const latency = meter.createHistogram('http.duration', { unit: 'ms', advice: { explicitBucketBoundaries: [5, 10, 25, 50, 100] } })`
- `Metric.summary` → `meter.createHistogram('http.duration', { unit: 'ms' })` and quantiles in the backend
- `Metric.summaryWithTimestamp` → `meter.createHistogram(…)`; the SDK timestamps each recording
- `Metric.timer` → `const t0 = now(); …; latency.record(now() - t0, { route })`
- `Metric.value` → In tests: `exporter.getMetrics()` on the SDK's `InMemoryMetricExporter`
- `Metric.modify` → `upDown.add(delta, attrs)`
- `Metric.update` → `counter.add(1, attrs)` / `gauge.record(v, attrs)` / `histogram.record(v, attrs)`
- `Metric.Registration` → The `ObservableGauge` returned by `meter.createObservableGauge(name)`
- `Metric.remove` → `observable.removeCallback(cb)`; synchronous instruments have no per-series removal
- `Metric.removeUnsafe` → `observable.removeCallback(cb)`
- `Metric.registerUnsafe` → `meter.createObservableGauge('queue.depth').addCallback((r) => r.observe(queue.size, { name }))`
- `Metric.snapshot` → `await reader.collect()` on an SDK `MetricReader`
- `Metric.dump` → `new ConsoleMetricExporter()` on a periodic reader during development
- `Metric.snapshotUnsafe` → `await reader.collect()`

**The concept is gone; write this instead** (`not-needed`, 10)

- `Metric.Metric` → Nothing to write; import the instrument types from `@opentelemetry/api`
- `Metric.CurrentMetricAttributesKey` → `counter.add(1, { tenant })` (attributes are an argument)
- `Metric.CurrentMetricAttributes` → `counter.add(1, { tenant })`
- `Metric.isMetric` → Nothing to write; the instrument is a typed module-level constant
- `Metric.FiberRuntimeMetricsKey` → Nothing to write; there are no fibers to count (DL-01)
- `Metric.FiberRuntimeMetricsService` → Nothing to write; there are no fibers to count (DL-01)
- `Metric.FiberRuntimeMetrics` → Nothing to write; there are no fibers to count (DL-01)
- `Metric.FiberRuntimeMetricsImpl` → Nothing to write; there are no fibers to count (DL-01)
- `Metric.disableRuntimeMetricsLayer` → Nothing to write; nothing is collected unless you register an OTel SDK
- `Metric.disableRuntimeMetrics` → Nothing to write; nothing is collected unless you register an OTel SDK

## Use these instead

`Metric.counter`, for teams who wanted a second place to define the counter before OpenTelemetry sees it.

- [@opentelemetry/api](https://www.npmjs.com/package/@opentelemetry/api): the Metrics API: meters, counters, histograms, gauges, attributes. Fits because: it is the contract `@better-effect/opentelemetry` already targets; a no-op until an SDK is registered, so libraries can call it freely
- [@opentelemetry/sdk-metrics](https://www.npmjs.com/package/@opentelemetry/sdk-metrics): the SDK: readers, views, bucket boundaries, exporters. Fits because: configured once at the composition root, outside op code
- [@prometheus-io/client](https://www.npmjs.com/package/@prometheus-io/client): Prometheus-native metrics with a scrape endpoint. Fits because: for services that expose `/metrics` and have no OTel collector; plain objects you put in deps

## Notes and gaps

- G1 parity table: logging, metrics and tracing are "OpenTelemetry API directly". An instrument is created once at module level (`const requests = meter.createCounter('http.requests')`) and updated with a plain synchronous call inside the op (`requests.add(1, { route })`). Nothing to `yield`, nothing to provide.
- Attributes are an argument of each recording call (or a small wrapper closure). Upstream's "current metric attributes" reference is ambient fiber state, which does not exist here (G2 5.2 lists the ambient values: `signal`, `now`, `sleep`).
- Reading values back (`value`, `snapshot`, `dump`) is the SDK's job: a `MetricReader` or exporter. In tests use the SDK's in-memory exporter, or pass a fake meter in deps.
- Summaries (client-side quantiles) have no OTel instrument in the stable API; the OTel answer is a histogram with suitable buckets and quantiles computed by the backend. `@prometheus-io/client` has a real `Summary` if one is required.
- Open question Q-C10-01: should `@better-effect/opentelemetry` record metrics for named ops automatically (a duration histogram and a failure counter keyed by op name and error `name`), the way it creates spans automatically (CC-07)? Upstream's nearest feature is its fiber runtime metrics, which has no meaning without fibers, but "how many ops ran, how long, how many failed with which tag" is the same need. Options: (a) spans only, derive metrics in the collector (spanmetrics); (b) opt-in `traced(name, op, { metrics: true })`; (c) on by default when a meter provider is registered.

---
<!-- file: api/packages/effect/MutableHashMap.md -->

# packages/effect/MutableHashMap → better-effect

Upstream purpose: A mutable key-value map that looks keys up by upstream's structural equality and hash instead of by reference, with the usual get, set, modify, remove and iteration operations.

Module disposition: platform → `Map`

Package fate: see package summary

## Exports (17)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `MutableHashMap` | interface | `platform` | `Map<K, V>` | Built-in |
| `isMutableHashMap` | const | `platform` | `x instanceof Map` | Built-in |
| `empty` | const | `platform` | `new Map<K, V>()` | Built-in |
| `make` | const | `platform` | `new Map([[k1, v1], [k2, v2]])` | Built-in |
| `fromIterable` | const | `platform` | `new Map(entries)` | Built-in |
| `get` | const | `platform` | `m.get(k)` (returns `V \| undefined`) | No Option |
| `keys` | const | `platform` | `m.keys()` | Built-in |
| `values` | const | `platform` | `m.values()` | Built-in |
| `has` | const | `platform` | `m.has(k)` | Built-in |
| `set` | const | `platform` | `m.set(k, v)` | Built-in |
| `modify` | const | `platform` | `if (m.has(k)) m.set(k, f(m.get(k)!))` | Two calls |
| `modifyAt` | const | `platform` | `const next = f(m.get(k)); next === undefined ? m.delete(k) : m.set(k, next)` | Upsert or delete in one line |
| `remove` | const | `platform` | `m.delete(k)` | Built-in |
| `clear` | const | `platform` | `m.clear()` | Built-in |
| `size` | const | `platform` | `m.size` | Built-in |
| `isEmpty` | const | `platform` | `m.size === 0` | Built-in |
| `forEach` | const | `platform` | `m.forEach((v, k) => …)` or `for (const [k, v] of m)` | Built-in |

## You already have this

`Map`, with a longer import path.

**The platform already does it** (`platform`, 17)

- `MutableHashMap.MutableHashMap` → `Map<K, V>`
- `MutableHashMap.isMutableHashMap` → `x instanceof Map`
- `MutableHashMap.empty` → `new Map<K, V>()`
- `MutableHashMap.make` → `new Map([[k1, v1], [k2, v2]])`
- `MutableHashMap.fromIterable` → `new Map(entries)`
- `MutableHashMap.get` → `m.get(k)` (returns `V | undefined`)
- `MutableHashMap.keys` → `m.keys()`
- `MutableHashMap.values` → `m.values()`
- `MutableHashMap.has` → `m.has(k)`
- `MutableHashMap.set` → `m.set(k, v)`
- `MutableHashMap.modify` → `if (m.has(k)) m.set(k, f(m.get(k)!))`
- `MutableHashMap.modifyAt` → `const next = f(m.get(k)); next === undefined ? m.delete(k) : m.set(k, next)`
- `MutableHashMap.remove` → `m.delete(k)`
- `MutableHashMap.clear` → `m.clear()`
- `MutableHashMap.size` → `m.size`
- `MutableHashMap.isEmpty` → `m.size === 0`
- `MutableHashMap.forEach` → `m.forEach((v, k) => …)` or `for (const [k, v] of m)`

## Use these instead

Optional. The built-in has been shipping since 2015.

- Nothing to install: `Map`, `Map.groupBy`, iterator helpers on `m.entries()`

## Notes and gaps

- The only thing `Map` does not do is treat two structurally equal objects as the same key. Use a primitive key or a key function (for example a string built from the parts), as recorded for Hash and Equal in the previous batches.
- Lookups return `V | undefined`; use `m.has(k)` first when `undefined` is a valid value. No Option type.
- Shared mutable state across `await` points needs `semaphore(1)` from `@better-effect/sync` around the read-modify-write, exactly as with any other variable.

---
<!-- file: api/packages/effect/MutableHashSet.md -->

# packages/effect/MutableHashSet → better-effect

Upstream purpose: A mutable set whose membership test uses upstream's structural equality and hash rather than reference identity.

Module disposition: platform → `Set`

Package fate: see package summary

## Exports (10)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `MutableHashSet` | interface | `platform` | `Set<T>` | Built-in |
| `isMutableHashSet` | const | `platform` | `x instanceof Set` | Built-in |
| `empty` | const | `platform` | `new Set<T>()` | Built-in |
| `fromIterable` | const | `platform` | `new Set(iterable)` | Built-in |
| `make` | const | `platform` | `new Set([a, b, c])` | Built-in |
| `add` | const | `platform` | `s.add(x)` | Built-in |
| `has` | const | `platform` | `s.has(x)` | Built-in |
| `remove` | const | `platform` | `s.delete(x)` | Built-in |
| `size` | const | `platform` | `s.size` | Built-in |
| `clear` | const | `platform` | `s.clear()` | Built-in |

## You already have this

`Set`, after a gap year studying category theory.

**The platform already does it** (`platform`, 10)

- `MutableHashSet.MutableHashSet` → `Set<T>`
- `MutableHashSet.isMutableHashSet` → `x instanceof Set`
- `MutableHashSet.empty` → `new Set<T>()`
- `MutableHashSet.fromIterable` → `new Set(iterable)`
- `MutableHashSet.make` → `new Set([a, b, c])`
- `MutableHashSet.add` → `s.add(x)`
- `MutableHashSet.has` → `s.has(x)`
- `MutableHashSet.remove` → `s.delete(x)`
- `MutableHashSet.size` → `s.size`
- `MutableHashSet.clear` → `s.clear()`

## Use these instead

Optional. Nothing here needs a package.

- Nothing to install: `Set` and the ES2025 set methods (`union`, `intersection`, `difference`, `isSubsetOf`)

## Notes and gaps

- As with MutableHashMap, the missing piece is structural membership. Store a primitive key (`set.add(user.id)`) or keep a `Map<string, T>` keyed by a key function.

---
<!-- file: api/packages/effect/MutableList.md -->

# packages/effect/MutableList → better-effect

Upstream purpose: A mutable linked list of array chunks tuned for queue workloads: cheap append and prepend, taking one, N or all elements from the front, filtering and removing in place. It is the buffer behind upstream's queues.

Module disposition: platform → a plain array used as a queue (`push`, `shift`, `splice`), or `@better-effect/sync` `channel` when consumers must wait

Package fate: see package summary

## Exports (20)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `MutableList` | interface | `platform` | `T[]` | Built-in |
| `MutableList` | namespace | `not-needed` | Nothing to write; an array has no internal bucket type to name | Internal chunk types |
| `Empty` | const | `platform` | `undefined` from `q.shift()`, or check `q.length === 0` first | No sentinel symbol |
| `Empty` | type | `platform` | `undefined` | Same |
| `make` | const | `platform` | `const q: T[] = []` | Built-in |
| `append` | const | `platform` | `q.push(x)` | Built-in |
| `prepend` | const | `platform` | `q.unshift(x)` | Built-in |
| `prependAll` | const | `platform` | `q.unshift(...items)` | Built-in |
| `prependAllUnsafe` | const | `platform` | `q.unshift(...items)` | The "unsafe" variant adopts the array without copying; irrelevant here |
| `appendAll` | const | `platform` | `q.push(...items)` (for very large inputs: `for (const x of items) q.push(x)`) | Spread has an argument-count limit |
| `appendAllUnsafe` | const | `platform` | `q.push(...items)` | Same |
| `clear` | const | `platform` | `q.length = 0` | Built-in |
| `takeN` | const | `platform` | `q.splice(0, n)` | Returns the removed elements |
| `takeNVoid` | const | `platform` | `q.splice(0, n)` (ignore the result) | Same call |
| `takeAll` | const | `platform` | `q.splice(0)` | Empties the array and returns its contents |
| `take` | const | `platform` | `q.shift()` (returns `T \| undefined`) | Built-in |
| `toArrayN` | const | `platform` | `q.slice(0, n)` | Copy without removing |
| `toArray` | const | `platform` | `[...q]` | Copy without removing |
| `filter` | const | `platform` | `q.splice(0, q.length, ...q.filter(pred))`, or reassign `q = q.filter(pred)` | In-place when the reference is shared |
| `remove` | const | `platform` | `q.splice(0, q.length, ...q.filter((x) => x !== value))` | Removes every occurrence, by `===` |

## You already have this

A linked list of arrays, so that an array can be avoided.

**The platform already does it** (`platform`, 19)

- `MutableList.MutableList` → `T[]`
- `MutableList.Empty` → `undefined` from `q.shift()`, or check `q.length === 0` first
- `MutableList.Empty` → `undefined`
- `MutableList.make` → `const q: T[] = []`
- `MutableList.append` → `q.push(x)`
- `MutableList.prepend` → `q.unshift(x)`
- `MutableList.prependAll` → `q.unshift(...items)`
- `MutableList.prependAllUnsafe` → `q.unshift(...items)`
- `MutableList.appendAll` → `q.push(...items)` (for very large inputs: `for (const x of items) q.push(x)`)
- `MutableList.appendAllUnsafe` → `q.push(...items)`
- `MutableList.clear` → `q.length = 0`
- `MutableList.takeN` → `q.splice(0, n)`
- `MutableList.takeNVoid` → `q.splice(0, n)` (ignore the result)
- `MutableList.takeAll` → `q.splice(0)`
- `MutableList.take` → `q.shift()` (returns `T | undefined`)
- `MutableList.toArrayN` → `q.slice(0, n)`
- `MutableList.toArray` → `[...q]`
- `MutableList.filter` → `q.splice(0, q.length, ...q.filter(pred))`, or reassign `q = q.filter(pred)`
- `MutableList.remove` → `q.splice(0, q.length, ...q.filter((x) => x !== value))`

**The concept is gone; write this instead** (`not-needed`, 1)

- `MutableList.MutableList` → Nothing to write; an array has no internal bucket type to name

## Use these instead

Optional, for the day a profiler shows `shift()` on your hot path.

- Nothing to install: `Array` (`push`, `unshift`, `shift`, `splice`, `length = 0`)
- [yocto-queue](https://www.npmjs.com/package/yocto-queue): tiny linked-list FIFO queue. Fits because: O(1) dequeue, iterable, no dependencies; a plain data structure with no runtime

## Notes and gaps

- This is an internal buffer type that upstream exports. Application code that wants a queue between producers and consumers uses `@better-effect/sync` `channel` (see Queue); code that only needs a list uses an array.
- `Array.prototype.shift` is O(n) in the worst case, but engines optimise it for small and medium arrays. Measure before replacing it.
- Upstream signals "nothing to take" with a sentinel symbol; an array gives `undefined`. If `undefined` is a valid element, check `q.length` first.

---
<!-- file: api/packages/effect/MutableRef.md -->

# packages/effect/MutableRef → better-effect

Upstream purpose: A synchronous mutable cell holding one value, with get, set, update, compare-and-set and counter/boolean conveniences.

Module disposition: platform → a `let` variable, or a `{ current: T }` object when the cell must be shared

Package fate: see package summary

## Exports (17)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `MutableRef` | interface | `platform` | `let n = 0`, or `type Cell<T> = { current: T }` | A variable |
| `make` | const | `platform` | `const ref = { current: 0 }` | Object literal |
| `compareAndSet` | const | `platform` | `if (ref.current === expected) { ref.current = next; }` | Atomic already: no `await` in between |
| `decrement` | const | `platform` | `ref.current--` | Operator |
| `decrementAndGet` | const | `platform` | `--ref.current` | Prefix operator returns the new value |
| `get` | const | `platform` | `ref.current` | Property read |
| `getAndDecrement` | const | `platform` | `ref.current--` | Postfix operator returns the old value |
| `getAndIncrement` | const | `platform` | `ref.current++` | Postfix operator returns the old value |
| `getAndSet` | const | `platform` | `const old = ref.current; ref.current = next;` | Two statements |
| `getAndUpdate` | const | `platform` | `const old = ref.current; ref.current = f(old);` | Two statements |
| `increment` | const | `platform` | `ref.current++` | Operator |
| `incrementAndGet` | const | `platform` | `++ref.current` | Prefix operator returns the new value |
| `set` | const | `platform` | `ref.current = value` | Assignment |
| `setAndGet` | const | `platform` | `(ref.current = value)` | Assignment is an expression |
| `update` | const | `platform` | `ref.current = f(ref.current)` | Assignment |
| `updateAndGet` | const | `platform` | `(ref.current = f(ref.current))` | Assignment is an expression |
| `toggle` | const | `platform` | `ref.current = !ref.current` | Operator |

## You already have this

Seventeen exports for the assignment operator.

**The platform already does it** (`platform`, 17)

- `MutableRef.MutableRef` → `let n = 0`, or `type Cell<T> = { current: T }`
- `MutableRef.make` → `const ref = { current: 0 }`
- `MutableRef.compareAndSet` → `if (ref.current === expected) { ref.current = next; }`
- `MutableRef.decrement` → `ref.current--`
- `MutableRef.decrementAndGet` → `--ref.current`
- `MutableRef.get` → `ref.current`
- `MutableRef.getAndDecrement` → `ref.current--`
- `MutableRef.getAndIncrement` → `ref.current++`
- `MutableRef.getAndSet` → `const old = ref.current; ref.current = next;`
- `MutableRef.getAndUpdate` → `const old = ref.current; ref.current = f(old);`
- `MutableRef.increment` → `ref.current++`
- `MutableRef.incrementAndGet` → `++ref.current`
- `MutableRef.set` → `ref.current = value`
- `MutableRef.setAndGet` → `(ref.current = value)`
- `MutableRef.update` → `ref.current = f(ref.current)`
- `MutableRef.updateAndGet` → `(ref.current = f(ref.current))`
- `MutableRef.toggle` → `ref.current = !ref.current`

## Use these instead

Optional. The language has had variables for some time.

- Nothing to install: `let`, `const state = { current: 0 }`, `++`, `--`, `!`

## Notes and gaps

- G1 parity table: "no `Ref` (plain variables)". JavaScript is single-threaded per realm, so a synchronous read-modify-write on a variable is already atomic; compare-and-set only matters across `await` points, and there the tool is `semaphore(1)` from `@better-effect/sync`.
- When the value must be shared between closures or passed in deps, use an object with one field (`{ current }`, the React ref shape) so every holder sees the update.

---
<!-- file: api/packages/effect/Newtype.md -->

# packages/effect/Newtype → better-effect

Upstream purpose: Nominal wrapper types at the type level only: a carrier type tagged with a unique key so two aliases of `string` cannot be mixed up, with helpers to unwrap the value and to lift equivalence, order, combiner and reducer instances from the carrier.

Module disposition: platform → a TypeScript branded intersection type: `type UserId = string & { readonly __brand: 'UserId' }`

Package fate: see package summary

## Exports (8)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Newtype` | interface | `platform` | `type UserId = string & { readonly __brand: 'UserId' }` | Branded intersection |
| `Newtype` | namespace | `platform` | `type Carrier<T> = T extends infer C & { readonly __brand: unknown } ? C : never`, or `UnwrapTagged` from type-fest | Rarely needed; the carrier is written in the alias |
| `value` | const | `platform` | Nothing to write: a `UserId` is already usable as a `string` | Brands are assignable to their carrier |
| `makeIso` | function | `not-needed` | `(s: string) => s as UserId` to wrap; unwrap is implicit | No optics (see Optic) |
| `makeEquivalence` | const | `not-needed` | `a === b` | The carrier's equality applies as-is |
| `makeOrder` | const | `not-needed` | `ids.toSorted((a, b) => a.localeCompare(b))` | The carrier's comparator applies as-is |
| `makeCombiner` | const | `not-needed` | `(a: Cents, b: Cents) => (a + b) as Cents` | Write the function; one cast at the result |
| `makeReducer` | const | `not-needed` | `amounts.reduce((a, b) => a + b, 0) as Cents` | `reduce` with one cast |

## You already have this

A wrapper with no runtime representation, and five functions for lifting things through it.

**The platform already does it** (`platform`, 3)

- `Newtype.Newtype` → `type UserId = string & { readonly __brand: 'UserId' }`
- `Newtype.Newtype` → `type Carrier<T> = T extends infer C & { readonly __brand: unknown } ? C : never`, or `UnwrapTagged` from type-fest
- `Newtype.value` → Nothing to write: a `UserId` is already usable as a `string`

**The concept is gone; write this instead** (`not-needed`, 5)

- `Newtype.makeIso` → `(s: string) => s as UserId` to wrap; unwrap is implicit
- `Newtype.makeEquivalence` → `a === b`
- `Newtype.makeOrder` → `ids.toSorted((a, b) => a.localeCompare(b))`
- `Newtype.makeCombiner` → `(a: Cents, b: Cents) => (a + b) as Cents`
- `Newtype.makeReducer` → `amounts.reduce((a, b) => a + b, 0) as Cents`

## Use these instead

Optional. A brand is one line of TypeScript.

- Nothing to install: `type UserId = string & { readonly __brand: 'UserId' }` and `value as UserId` at the trust boundary
- [type-fest](https://www.npmjs.com/package/type-fest): `Tagged<Base, 'Name'>` and `UnwrapTagged` type helpers. Fits because: types only, zero runtime, erased by the compiler
- [zod](https://www.npmjs.com/package/zod): validators with `.brand<'UserId'>()`. Fits because: Standard Schema compliant, so `decode(schema)` in `@better-effect/schema` returns the branded type after a real check

## Notes and gaps

- Same answer as Brand in batch C08: a pure type-level brand is a plain intersection; a validated brand comes from the Standard Schema validator through `@better-effect/schema` `decode(schema)`. better-effect ships no branding helper of its own.
- A branded `string` is still a `string` at runtime and in the type system (it is assignable to `string`), so comparing, sorting, concatenating and reducing need no lifted instances. Every `make*` export of this module is the identity on the carrier's comparator.
- Upstream's `Newtype` is opaque (not assignable to the carrier) and needs `value` to unwrap. If opacity is wanted, wrap in an object: `type UserId = { readonly userId: string }`. That costs an allocation and buys a real boundary.

---
<!-- file: api/packages/effect/NonEmptyIterable.md -->

# packages/effect/NonEmptyIterable → better-effect

Upstream purpose: A type-level brand for iterables known to contain at least one element, plus a function that splits such an iterable into its first element and an iterator over the rest.

Module disposition: platform → the tuple type `readonly [T, ...T[]]` and destructuring

Package fate: see package summary

## Exports (3)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `nonEmpty` | const | `not-needed` | Nothing to write; the tuple type carries the fact | Phantom brand symbol |
| `NonEmptyIterable` | interface | `platform` | `readonly [T, ...T[]]` | Tuple with a required first element |
| `unprepend` | const | `platform` | `const [head, ...tail] = xs` (arrays), or `const it = xs[Symbol.iterator](); const first = it.next();` (lazy) | Check `first.done` in the lazy case |

## You already have this

A promise that the iterable is not empty, kept in a phantom symbol.

**The platform already does it** (`platform`, 2)

- `NonEmptyIterable.NonEmptyIterable` → `readonly [T, ...T[]]`
- `NonEmptyIterable.unprepend` → `const [head, ...tail] = xs` (arrays), or `const it = xs[Symbol.iterator](); const first = it.next();` (lazy)

**The concept is gone; write this instead** (`not-needed`, 1)

- `NonEmptyIterable.nonEmpty` → Nothing to write; the tuple type carries the fact

## Use these instead

Optional. Tuples and destructuring are language features.

- Nothing to install: `readonly [T, ...T[]]`, `const [head, ...tail] = xs`, `iterator.next()`

## Notes and gaps

- Non-emptiness is expressed on arrays (a tuple type with a required first element), where TypeScript can check it. A lazily produced iterable cannot be proven non-empty by the compiler, so the check is a runtime `if (first.done)`.
- A guard for arrays is one line: `const isNonEmpty = <T>(xs: readonly T[]): xs is readonly [T, ...T[]] => xs.length > 0`.

---
<!-- file: api/packages/effect/Number.md -->

# packages/effect/Number → better-effect

Upstream purpose: Function forms of number operations: arithmetic, comparison, clamping, min/max, sign, safe division, rounding to a precision, parsing from a string, and Order/Equivalence/Reducer instances for numbers.

Module disposition: platform → arithmetic operators, `Math`, `Number`

Package fate: see package summary

## Exports (30)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Number` | const | `platform` | `Number` (the global) | Upstream re-exports the constructor |
| `isNumber` | const | `platform` | `typeof x === 'number'` | `typeof` |
| `sum` | const | `platform` | `a + b` | Operator |
| `multiply` | const | `platform` | `a * b` | Operator |
| `subtract` | const | `platform` | `a - b` | Operator |
| `divide` | const | `platform` | `b === 0 ? undefined : a / b` | No Option; the zero case is visible |
| `divideUnsafe` | const | `platform` | `a / b` | Operator; yields `Infinity` or `NaN` on zero instead of throwing |
| `increment` | const | `platform` | `n + 1` | Operator |
| `decrement` | const | `platform` | `n - 1` | Operator |
| `Order` | const | `platform` | `(a: number, b: number) => a - b` | Comparator for `toSorted` |
| `Equivalence` | const | `platform` | `a === b` (`Object.is(a, b)` if `NaN` must equal `NaN`) | Operator |
| `isLessThan` | const | `platform` | `a < b` | Operator |
| `isLessThanOrEqualTo` | const | `platform` | `a <= b` | Operator |
| `isGreaterThan` | const | `platform` | `a > b` | Operator |
| `isGreaterThanOrEqualTo` | const | `platform` | `a >= b` | Operator |
| `between` | const | `platform` | `n >= min && n <= max` | Expression |
| `clamp` | const | `platform` | `Math.min(Math.max(n, min), max)` | `Math.clamp` once the TC39 proposal ships |
| `min` | const | `platform` | `Math.min(a, b)` | Built-in |
| `max` | const | `platform` | `Math.max(a, b)` | Built-in |
| `sign` | const | `platform` | `Math.sign(n)` | Built-in |
| `sumAll` | const | `platform` | `xs.reduce((a, b) => a + b, 0)` | `Math.sumPrecise(xs)` where available |
| `multiplyAll` | const | `platform` | `xs.reduce((a, b) => a * b, 1)` | `reduce` |
| `remainder` | const | `platform` | `a % b` | Upstream corrects float artefacts for decimals; for money use integer minor units |
| `nextPow2` | const | `platform` | `n <= 1 ? 1 : 2 ** Math.ceil(Math.log2(n))` (32-bit: `1 << (32 - Math.clz32(n - 1))`) | One-liner |
| `parse` | const | `platform` | `const n = Number(s); Number.isFinite(n) && s.trim() !== '' ? n : undefined` | For external input prefer `decode(schema)` from `@better-effect/schema` |
| `round` | const | `platform` | `Math.round(n * 10 ** p) / 10 ** p`, or `Number(n.toFixed(p))` | Display rounding belongs to `Intl.NumberFormat` |
| `ReducerSum` | const | `platform` | `xs.reduce((a, b) => a + b, 0)` | Initial value 0 |
| `ReducerMultiply` | const | `platform` | `xs.reduce((a, b) => a * b, 1)` | Initial value 1 |
| `ReducerMax` | const | `platform` | `xs.reduce((a, b) => Math.max(a, b), -Infinity)` | Initial value `-Infinity` |
| `ReducerMin` | const | `platform` | `xs.reduce((a, b) => Math.min(a, b), Infinity)` | Initial value `Infinity` |

## You already have this

`Number.sum(a, b)`. For when `+` felt too direct.

**The platform already does it** (`platform`, 30)

- `Number.Number` → `Number` (the global)
- `Number.isNumber` → `typeof x === 'number'`
- `Number.sum` → `a + b`
- `Number.multiply` → `a * b`
- `Number.subtract` → `a - b`
- `Number.divide` → `b === 0 ? undefined : a / b`
- `Number.divideUnsafe` → `a / b`
- `Number.increment` → `n + 1`
- `Number.decrement` → `n - 1`
- `Number.Order` → `(a: number, b: number) => a - b`
- `Number.Equivalence` → `a === b` (`Object.is(a, b)` if `NaN` must equal `NaN`)
- `Number.isLessThan` → `a < b`
- `Number.isLessThanOrEqualTo` → `a <= b`
- `Number.isGreaterThan` → `a > b`
- `Number.isGreaterThanOrEqualTo` → `a >= b`
- `Number.between` → `n >= min && n <= max`
- `Number.clamp` → `Math.min(Math.max(n, min), max)`
- `Number.min` → `Math.min(a, b)`
- `Number.max` → `Math.max(a, b)`
- `Number.sign` → `Math.sign(n)`
- `Number.sumAll` → `xs.reduce((a, b) => a + b, 0)`
- `Number.multiplyAll` → `xs.reduce((a, b) => a * b, 1)`
- `Number.remainder` → `a % b`
- `Number.nextPow2` → `n <= 1 ? 1 : 2 ** Math.ceil(Math.log2(n))` (32-bit: `1 << (32 - Math.clz32(n - 1))`)
- `Number.parse` → `const n = Number(s); Number.isFinite(n) && s.trim() !== '' ? n : undefined`
- `Number.round` → `Math.round(n * 10 ** p) / 10 ** p`, or `Number(n.toFixed(p))`
- `Number.ReducerSum` → `xs.reduce((a, b) => a + b, 0)`
- `Number.ReducerMultiply` → `xs.reduce((a, b) => a * b, 1)`
- `Number.ReducerMax` → `xs.reduce((a, b) => Math.max(a, b), -Infinity)`
- `Number.ReducerMin` → `xs.reduce((a, b) => Math.min(a, b), Infinity)`

## Use these instead

Optional. The operators are already installed.

- Nothing to install: `+ - * / %`, comparison operators, `Math.min/max/sign/round/clz32`, `Number()`, `Number.isFinite`
- [es-toolkit](https://www.npmjs.com/package/es-toolkit): `clamp`, `inRange`, `sum`, `round` as small tree-shakable functions. Fits because: for teams that prefer named helpers; plain functions, no wrappers

## Notes and gaps

- Division by zero: upstream's `divide` returns an Option. Here the choice is explicit at the call site: `b === 0 ? undefined : a / b`, or let it be `Infinity`/`NaN` and check `Number.isFinite` once.
- Parsing: `Number(s)` accepts the empty string as `0` and `parseFloat` accepts trailing garbage. For user or config input the right tool is the validator behind `@better-effect/schema` (`decode(schema)` gives `Op<number, ParseError>`).
- The Reducer constants are an initial value plus a binary function. `xs.reduce((a, b) => a + b, 0)`; `Math.max(...xs)` for small arrays.

---
<!-- file: api/packages/effect/Optic.md -->

# packages/effect/Optic → better-effect

Upstream purpose: Functional optics for immutable data: composable getters and setters (iso, lens, prism, optional, traversal) that read, replace or transform a part deep inside a structure without mutating it, with ready-made optics for record entries, Option and Result.

Module disposition: not-needed → object and array spread for shallow updates, `structuredClone` plus assignment or an immutable-update library for deep ones

Package fate: see package summary

## Exports (24)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Iso` | interface | `not-needed` | Two functions: `const toCents = (d: number) => Math.round(d * 100); const toDollars = (c: number) => c / 100` | A reversible conversion is a pair of functions |
| `makeIso` | function | `not-needed` | `const celsius = { to: (f: number) => (f - 32) / 1.8, from: (c: number) => c * 1.8 + 32 }` | Object literal with two functions |
| `Lens` | interface | `not-needed` | `user.address.city` to read; `{ ...user, address: { ...user.address, city } }` to write | Property access and spread |
| `makeLens` | function | `not-needed` | `const setCity = (u: User, city: string): User => ({ ...u, address: { ...u.address, city } })` | A named update function, when the update repeats |
| `Prism` | interface | `not-needed` | `shape.kind === 'Circle' ? shape.r : undefined` | Narrow, then read |
| `makePrism` | function | `not-needed` | `const radius = (s: Shape) => (s.kind === 'Circle' ? s.r : undefined)` and `const circle = (r: number): Shape => ({ kind: 'Circle', r })` | A partial getter and a constructor |
| `fromChecks` | function | `standard` | `const r = await run(decode(PositiveInt)(n), {})` with a Standard Schema validator | Validation lives in `@better-effect/schema` |
| `Optional` | interface | `not-needed` | `user.address?.city` to read; `user.address ? { ...user, address: { ...user.address, city } } : user` to write | Optional chaining and a condition |
| `makeOptional` | function | `not-needed` | `const setCity = (u: User, city: string) => (u.address ? { ...u, address: { ...u.address, city } } : u)` | Same, named |
| `Traversal` | interface | `not-needed` | `order.items.map((i) => i.price)` to read; `{ ...order, items: order.items.map(f) }` to write | `map` |
| `get` | const | `platform` | `user.address.city` | Property access |
| `getResult` | const | `platform` | `user.address?.city` (`undefined` when absent) | Optional chaining; no Result |
| `set` | const | `platform` | `({ kind: 'Circle', r })` (build the whole from the part) | Object literal |
| `replace` | const | `platform` | `{ ...user, name }`; arrays: `xs.with(i, v)` | Spread; returns the original shape untouched elsewhere |
| `replaceResult` | const | `platform` | `user.address ? { ...user, address: { ...user.address, city } } : undefined` | `undefined` signals "no such part" |
| `modify` | const | `platform` | `{ ...user, age: user.age + 1 }` | Spread with a computed field |
| `getAll` | const | `platform` | `order.items.map((i) => i.price)` | `map` / `flatMap` |
| `modifyAll` | const | `platform` | `{ ...order, items: order.items.map((i) => ({ ...i, price: i.price * 2 })) }` | `map` inside a spread |
| `id` | function | `platform` | `(x) => x`, or nothing at all | Identity |
| `entries` | function | `platform` | `Object.entries(rec)` and `Object.fromEntries(pairs)` | Built-in pair |
| `some` | function | `platform` | `x` after `if (x !== undefined)` | No Option type |
| `none` | function | `platform` | `x === undefined` | No Option type |
| `success` | function | `platform` | `r.kind === 'ok' ? r.value : undefined` | `Result` from `@better-effect/core` is a plain union |
| `failure` | function | `platform` | `r.kind === 'ok' ? undefined : r.error` | Same |

## You already have this

Five kinds of optic to avoid typing three dots.

**The platform already does it** (`platform`, 14)

- `Optic.get` → `user.address.city`
- `Optic.getResult` → `user.address?.city` (`undefined` when absent)
- `Optic.set` → `({ kind: 'Circle', r })` (build the whole from the part)
- `Optic.replace` → `{ ...user, name }`; arrays: `xs.with(i, v)`
- `Optic.replaceResult` → `user.address ? { ...user, address: { ...user.address, city } } : undefined`
- `Optic.modify` → `{ ...user, age: user.age + 1 }`
- `Optic.getAll` → `order.items.map((i) => i.price)`
- `Optic.modifyAll` → `{ ...order, items: order.items.map((i) => ({ ...i, price: i.price * 2 })) }`
- `Optic.id` → `(x) => x`, or nothing at all
- `Optic.entries` → `Object.entries(rec)` and `Object.fromEntries(pairs)`
- `Optic.some` → `x` after `if (x !== undefined)`
- `Optic.none` → `x === undefined`
- `Optic.success` → `r.kind === 'ok' ? r.value : undefined`
- `Optic.failure` → `r.kind === 'ok' ? undefined : r.error`

**A standard already covers it** (`standard`, 1)

- `Optic.fromChecks` → `const r = await run(decode(PositiveInt)(n), {})` with a Standard Schema validator

**The concept is gone; write this instead** (`not-needed`, 9)

- `Optic.Iso` → Two functions: `const toCents = (d: number) => Math.round(d * 100); const toDollars = (c: number) => c / 100`
- `Optic.makeIso` → `const celsius = { to: (f: number) => (f - 32) / 1.8, from: (c: number) => c * 1.8 + 32 }`
- `Optic.Lens` → `user.address.city` to read; `{ ...user, address: { ...user.address, city } }` to write
- `Optic.makeLens` → `const setCity = (u: User, city: string): User => ({ ...u, address: { ...u.address, city } })`
- `Optic.Prism` → `shape.kind === 'Circle' ? shape.r : undefined`
- `Optic.makePrism` → `const radius = (s: Shape) => (s.kind === 'Circle' ? s.r : undefined)` and `const circle = (r: number): Shape => ({ kind: 'Circle', r })`
- `Optic.Optional` → `user.address?.city` to read; `user.address ? { ...user, address: { ...user.address, city } } : user` to write
- `Optic.makeOptional` → `const setCity = (u: User, city: string) => (u.address ? { ...u, address: { ...u.address, city } } : u)`
- `Optic.Traversal` → `order.items.map((i) => i.price)` to read; `{ ...order, items: order.items.map(f) }` to write

## Use these instead

Lenses, prisms and traversals: a whole hierarchy for the job `{ ...user, name }` does on one line.

- Nothing to install: spread (`{ ...o, k: v }`), `?.`, `structuredClone`, `xs.with(i, v)`, `xs.map(…)`
- [immer](https://www.npmjs.com/package/immer): write mutations against a draft, get an immutable result. Fits because: plain synchronous function, structural sharing, the code reads like ordinary assignment
- [mutative](https://www.npmjs.com/package/mutative): same draft idea, faster and smaller. Fits because: drop-in style `create(state, (draft) => { … })`; no classes or wrappers in your data

## Notes and gaps

- better-effect has no data-manipulation layer (RC-3: no standard library for everything). Reading a nested part is property access with `?.`; writing is spread, `Array.prototype.with`, or a draft-based library when nesting is deep.
- Sketch (example only): `const moved = { ...user, address: { ...user.address, city: 'Brno' } }`. With a draft library: `const moved = produce(user, (d) => { d.address.city = 'Brno'; })`.
- "May not be present" (prism, optional) is `T | undefined` on read and an `if` on write. Upstream reports a failed focus as a Result with a message; here the absent case is handled where it occurs.
- `fromChecks` builds a prism from schema checks; validation belongs to the Standard Schema validator through `@better-effect/schema`.

---
<!-- file: api/packages/effect/Option.md -->

# packages/effect/Option → better-effect

Upstream purpose: The optional-value container: `Some(value)` or `None`, with constructors from nullable values, guards, extraction with defaults, mapping and chaining, zipping and collecting several options, filtering, do-notation and generator syntax, and Equivalence/Order/Reducer instances.

Module disposition: platform → `T | undefined` with `??`, `?.`, `if (x !== undefined)` and control-flow narrowing

Package fate: see package summary

## Exports (68)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Option` | type | `platform` | `T \| undefined` | Union with `undefined` |
| `None` | interface | `platform` | `undefined` | The absent case |
| `OptionIterator` | interface | `not-needed` | Nothing to write; there is no generator protocol to implement | Support type for `Option.gen` |
| `Some` | interface | `platform` | `T` (the value itself) | No wrapper object |
| `OptionUnify` | interface | `not-needed` | Nothing to write; `A \| undefined \| B` is already a union | Type-level unification hook |
| `Option` | namespace | `platform` | `NonNullable<T>` to get the value type | Built-in utility type |
| `OptionUnifyIgnore` | interface | `not-needed` | Nothing to write; unions unify themselves | Same |
| `OptionTypeLambda` | interface | `not-needed` | Nothing to write; no higher-kinded types | HKT encoding |
| `none` | const | `platform` | `undefined` | Literal |
| `some` | const | `platform` | `value` | The value is the "some" |
| `isOption` | const | `not-needed` | Nothing to check; every value is a `T \| undefined` | No wrapper to detect |
| `isNone` | const | `platform` | `x === undefined` | Operator; narrows |
| `isSome` | const | `platform` | `x !== undefined` | Operator; narrows |
| `match` | const | `platform` | `x === undefined ? onNone() : onSome(x)` | Conditional expression |
| `toRefinement` | const | `platform` | `(a: A): a is B => f(a) !== undefined` | One-line type guard |
| `fromIterable` | const | `platform` | `const [first] = xs` (arrays: `xs[0]` or `xs.at(0)`) | First element or `undefined` |
| `getSuccess` | const | `platform` | `r.kind === 'ok' ? r.value : undefined` | `Result` from `@better-effect/core` is a plain union |
| `getFailure` | const | `platform` | `r.kind === 'ok' ? undefined : r.error` | Same |
| `getOrElse` | const | `platform` | `x ?? fallback` | Nullish coalescing; lazy on the right-hand side already |
| `orElse` | const | `platform` | `value !== undefined ? value : other()` | With plain absence, calls other once only for `undefined` and keeps a present null. Use this form only when a present payload cannot be `undefined`; use `??` only when present null is also impossible. With tags, use `value.kind === 'some' ? value : other()` so only `none` calls the fallback. |
| `orElseSome` | const | `platform` | `x ?? fallback` | Same operator |
| `orElseResult` | const | `platform` | `x !== undefined ? { from: 'first', value: x } : y !== undefined ? { from: 'second', value: y } : undefined` | Say which source won with a field you name |
| `firstSomeOf` | const | `platform` | `xs.find((x) => x !== undefined)`, or `a ?? b ?? c` | `find` |
| `fromNullishOr` | const | `platform` | `x ?? undefined` | Normalises `null` to `undefined` |
| `fromUndefinedOr` | const | `platform` | `x` | Already the representation |
| `fromNullOr` | const | `platform` | `x === null ? undefined : x` | Keeps `undefined` distinct only if you need that; usually `x ?? undefined` |
| `liftNullishOr` | const | `platform` | `(...args) => f(...args) ?? undefined` | Wrapper only needed to turn `null` into `undefined` |
| `getOrNull` | const | `platform` | `x ?? null` | For JSON and SQL boundaries |
| `getOrUndefined` | const | `platform` | `x` | Already the representation |
| `liftThrowable` | const | `platform` | `(...args) => { try { return f(...args); } catch { return undefined; } }` | Prefer `airlock({ classify: mapError })(…)` when the failure matters |
| `getOrThrowWith` | const | `platform` | `if (x === undefined) throw new Error('user missing');` | A defect (DL-27); for an expected case `return fail(new NotFound(…))` |
| `getOrThrow` | const | `platform` | `x!` when provably present, else `if (x === undefined) throw new Error(…)` | Non-null assertion is a compile-time claim only |
| `map` | const | `platform` | `x === undefined ? undefined : f(x)` (property access: `x?.name`) | Conditional or `?.` |
| `as` | const | `platform` | `x === undefined ? undefined : value` | Conditional |
| `asVoid` | const | `platform` | `x !== undefined` if presence matters, else nothing | No unit value to produce |
| `void` | re-export | `platform` | `undefined` | There is no "some of nothing"; use `true` if you need a present marker |
| `flatMap` | const | `platform` | `x === undefined ? undefined : f(x)` | Same as `map`: `T \| undefined` does not nest |
| `andThen` | const | `platform` | `value === undefined ? undefined : next(value)` | With plain absence, an Option callback forwards its result (flatMap); a value callback wraps it (map). Evaluate a direct argument once after the subject and before checking for absence; on presence, forward the saved Option or wrap the saved value. With tags, skip callbacks on `none`; on `some`, pass `value.value` and forward an Option result or wrap a plain result as `{ kind: 'some' as const, value: result }`, including `undefined`. |
| `flatMapNullishOr` | const | `platform` | `x?.address?.city ?? undefined` | Optional chaining |
| `flatten` | const | `platform` | `x` | `T \| undefined \| undefined` is `T \| undefined` |
| `zipRight` | const | `platform` | `a === undefined ? undefined : b` | Conditional |
| `zipLeft` | const | `platform` | `b === undefined ? undefined : a` | Conditional |
| `composeK` | const | `platform` | `(a: A) => { const b = f(a); return b === undefined ? undefined : g(b); }` | Function composition with a check |
| `tap` | const | `platform` | `value === undefined \|\| check(value) === undefined ? undefined : value` | With plain absence, calls check once only when present; callback absence propagates, while false or zero keeps value. With tags, skip check on `none`; on `some`, pass `value.value`, return `none` if the callback result is `none`, and otherwise keep the input. |
| `product` | const | `platform` | `a !== undefined && b !== undefined ? ([a, b] as const) : undefined` | Both or nothing |
| `productMany` | const | `platform` | `xs.every((x) => x !== undefined) ? xs : undefined` | `every` narrows with a type guard predicate |
| `all` | const | `platform` | `xs.includes(undefined) ? undefined : (xs as T[])`; for a struct: check each field, then build the object | All or nothing |
| `zipWith` | const | `platform` | `a !== undefined && b !== undefined ? f(a, b) : undefined` | Conditional |
| `reduceCompact` | const | `platform` | `xs.filter((x) => x !== undefined).reduce(f, zero)` | Filter, then reduce |
| `toArray` | const | `platform` | `x === undefined ? [] : [x]` | Same as `Array.fromOption` in batch C08 |
| `partitionMap` | const | `platform` | `const r = x === undefined ? undefined : f(x); const pass = r?.kind === 'ok' ? r.value : undefined; const failed = r && r.kind !== 'ok' ? r.error : undefined;` | Rare; usually an `if`/`else` |
| `filterMap` | const | `platform` | `x === undefined ? undefined : f(x)` | Same as `flatMap` |
| `filter` | const | `platform` | `x !== undefined && pred(x) ? x : undefined` | Conditional |
| `makeEquivalence` | const | `platform` | `(a, b) => a === undefined \|\| b === undefined ? a === b : eq(a, b)` | `===` when the value is primitive |
| `makeOrder` | const | `platform` | `(a, b) => a === undefined ? (b === undefined ? 0 : -1) : b === undefined ? 1 : cmp(a, b)` | Absent first; `toSorted` always puts `undefined` last regardless, so sort a filtered copy if that matters |
| `lift2` | const | `platform` | `(a?: A, b?: B) => (a !== undefined && b !== undefined ? f(a, b) : undefined)` | Wrapper with a check |
| `liftPredicate` | const | `platform` | `pred(x) ? x : undefined` | Conditional |
| `containsWith` | const | `platform` | `x !== undefined && eq(x, target)` | Expression |
| `contains` | const | `platform` | `x === target` | Operator |
| `exists` | const | `platform` | `x !== undefined && pred(x)` | Expression |
| `bindTo` | const | `platform` | `if (x === undefined) return undefined; const scope = { x };` | Do-notation is a function body with early returns |
| `let` | re-export | `platform` | `const total = a + b;` | A `const` declaration |
| `bind` | const | `platform` | `const y = f(x); if (y === undefined) return undefined;` | Declaration plus early return |
| `Do` | const | `platform` | `{` (the opening brace of a function body) | No builder object to start from |
| `gen` | const | `platform` | `const f = () => { const a = getA(); if (a === undefined) return undefined; const b = getB(a); if (b === undefined) return undefined; return a + b; }` | Early returns replace `yield*` |
| `makeReducer` | function | `platform` | `xs.filter((x) => x !== undefined).reduce(combine)` (guard the empty case: `.reduce(combine, undefined)` needs a typed seed) | Skip absent values, combine the rest |
| `makeCombinerFailFast` | function | `platform` | `(a, b) => (a === undefined \|\| b === undefined ? undefined : combine(a, b))` | Absent wins |
| `makeReducerFailFast` | function | `platform` | `xs.includes(undefined) ? undefined : (xs as T[]).reduce(combine, zero)` | All or nothing |

## You already have this

`Option.getOrElse(o, () => d)`. Also known as `o ?? d`.

**The platform already does it** (`platform`, 63)

- `Option.Option` → `T | undefined`
- `Option.None` → `undefined`
- `Option.Some` → `T` (the value itself)
- `Option.Option` → `NonNullable<T>` to get the value type
- `Option.none` → `undefined`
- `Option.some` → `value`
- `Option.isNone` → `x === undefined`
- `Option.isSome` → `x !== undefined`
- `Option.match` → `x === undefined ? onNone() : onSome(x)`
- `Option.toRefinement` → `(a: A): a is B => f(a) !== undefined`
- `Option.fromIterable` → `const [first] = xs` (arrays: `xs[0]` or `xs.at(0)`)
- `Option.getSuccess` → `r.kind === 'ok' ? r.value : undefined`
- `Option.getFailure` → `r.kind === 'ok' ? undefined : r.error`
- `Option.getOrElse` → `x ?? fallback`
- `Option.orElse` → `value !== undefined ? value : other()` (plain absence: keeps a present `null` and calls the fallback only for `undefined`; use only when present `undefined` is impossible. With tags, use `value.kind === 'some' ? value : other()`)
- `Option.orElseSome` → `x ?? fallback`
- `Option.orElseResult` → `x !== undefined ? { from: 'first', value: x } : y !== undefined ? { from: 'second', value: y } : undefined`
- `Option.firstSomeOf` → `xs.find((x) => x !== undefined)`, or `a ?? b ?? c`
- `Option.fromNullishOr` → `x ?? undefined`
- `Option.fromUndefinedOr` → `x`
- `Option.fromNullOr` → `x === null ? undefined : x`
- `Option.liftNullishOr` → `(...args) => f(...args) ?? undefined`
- `Option.getOrNull` → `x ?? null`
- `Option.getOrUndefined` → `x`
- `Option.liftThrowable` → `(...args) => { try { return f(...args); } catch { return undefined; } }`
- `Option.getOrThrowWith` → `if (x === undefined) throw new Error('user missing');`
- `Option.getOrThrow` → `x!` when provably present, else `if (x === undefined) throw new Error(…)`
- `Option.map` → `x === undefined ? undefined : f(x)` (property access: `x?.name`)
- `Option.as` → `x === undefined ? undefined : value`
- `Option.asVoid` → `x !== undefined` if presence matters, else nothing
- `Option.void` → `undefined`
- `Option.flatMap` → `x === undefined ? undefined : f(x)`
- `Option.andThen` → `value === undefined ? undefined : next(value)` (with plain absence, forward an Option result or wrap a plain value as present; use only when present `undefined` is impossible. A direct argument is evaluated once after the subject and before the absence check; on presence, forward the saved Option or wrap the saved value. With tags, skip callbacks on `none`; on `some`, pass `value.value` and forward an Option result or wrap a plain result as `{ kind: 'some' as const, value: result }`, including `undefined`)
- `Option.flatMapNullishOr` → `x?.address?.city ?? undefined`
- `Option.flatten` → `x`
- `Option.zipRight` → `a === undefined ? undefined : b`
- `Option.zipLeft` → `b === undefined ? undefined : a`
- `Option.composeK` → `(a: A) => { const b = f(a); return b === undefined ? undefined : g(b); }`
- `Option.tap` → `value === undefined || check(value) === undefined ? undefined : value` (with plain absence, propagates callback absence and keeps a present false or zero; use only when present `undefined` is impossible. With tags, skip check on `none`; on `some`, pass `value.value`, return `none` if the callback result is `none`, and otherwise keep the input)
- `Option.product` → `a !== undefined && b !== undefined ? ([a, b] as const) : undefined`
- `Option.productMany` → `xs.every((x) => x !== undefined) ? xs : undefined`
- `Option.all` → `xs.includes(undefined) ? undefined : (xs as T[])`; for a struct: check each field, then build the object
- `Option.zipWith` → `a !== undefined && b !== undefined ? f(a, b) : undefined`
- `Option.reduceCompact` → `xs.filter((x) => x !== undefined).reduce(f, zero)`
- `Option.toArray` → `x === undefined ? [] : [x]`
- `Option.partitionMap` → `const r = x === undefined ? undefined : f(x); const pass = r?.kind === 'ok' ? r.value : undefined; const failed = r && r.kind !== 'ok' ? r.error : undefined;`
- `Option.filterMap` → `x === undefined ? undefined : f(x)`
- `Option.filter` → `x !== undefined && pred(x) ? x : undefined`
- `Option.makeEquivalence` → `(a, b) => a === undefined || b === undefined ? a === b : eq(a, b)`
- `Option.makeOrder` → `(a, b) => a === undefined ? (b === undefined ? 0 : -1) : b === undefined ? 1 : cmp(a, b)`
- `Option.lift2` → `(a?: A, b?: B) => (a !== undefined && b !== undefined ? f(a, b) : undefined)`
- `Option.liftPredicate` → `pred(x) ? x : undefined`
- `Option.containsWith` → `x !== undefined && eq(x, target)`
- `Option.contains` → `x === target`
- `Option.exists` → `x !== undefined && pred(x)`
- `Option.bindTo` → `if (x === undefined) return undefined; const scope = { x };`
- `Option.let` → `const total = a + b;`
- `Option.bind` → `const y = f(x); if (y === undefined) return undefined;`
- `Option.Do` → `{` (the opening brace of a function body)
- `Option.gen` → `const f = () => { const a = getA(); if (a === undefined) return undefined; const b = getB(a); if (b === undefined) return undefined; return a + b; }`
- `Option.makeReducer` → `xs.filter((x) => x !== undefined).reduce(combine)` (guard the empty case: `.reduce(combine, undefined)` needs a typed seed)
- `Option.makeCombinerFailFast` → `(a, b) => (a === undefined || b === undefined ? undefined : combine(a, b))`
- `Option.makeReducerFailFast` → `xs.includes(undefined) ? undefined : (xs as T[]).reduce(combine, zero)`

**The concept is gone; write this instead** (`not-needed`, 5)

- `Option.OptionIterator` → Nothing to write; there is no generator protocol to implement
- `Option.OptionUnify` → Nothing to write; `A | undefined | B` is already a union
- `Option.OptionUnifyIgnore` → Nothing to write; unions unify themselves
- `Option.OptionTypeLambda` → Nothing to write; no higher-kinded types
- `Option.isOption` → Nothing to check; every value is a `T | undefined`

## Use these instead

Optional. `undefined` ships with every runtime.

- Nothing to install: `T | undefined`, `??`, `?.`, `??=`, `if (x === undefined) return …`, `xs.filter((x) => x !== undefined)`

## Notes and gaps

- Design stance: no Option type. Absence is `undefined`; the type is `T | undefined`; TypeScript's narrowing does what `isSome` did, and `strictNullChecks` (plus `noUncheckedIndexedAccess`) makes the compiler insist on the check. Batches C08 and C09 already map every Option-returning API this way.
- Mapping and chaining become ordinary statements. `Option.map(o, f)` is `o === undefined ? undefined : f(o)`; a chain of three is three early returns, or `a?.b?.c` when it is property access. Do-notation and `Option.gen` are a function body with `if (x === undefined) return undefined;` lines.
- Two cases `T | undefined` cannot express: (1) `undefined` itself is a valid value; (2) nested absence (`Option<Option<A>>`, "key present but empty" vs "key missing"). For both, use a small tagged union you own: `type Lookup<T> = { found: true; value: T } | { found: false }`. `Map.has` plus `Map.get` covers the common map case.
- `null` versus `undefined`: pick `undefined` inside the codebase and convert at the boundary with `x ?? undefined` (JSON and SQL drivers produce `null`).
- When absence is a failure the caller must handle, it is not an Option at all: `if (row === undefined) return fail(new NotFound({ id }))` puts it in `E` (CC-01).
- For migration, `@better-effect/cli` should rewrite `Option.fromNullishOr` / `getOrUndefined` round-trips at boundaries to nothing, and flag `Option<Option<A>>` and `Option<undefined>` for manual review.

---
<!-- file: api/packages/effect/Order.md -->

# packages/effect/Order → better-effect

Upstream purpose: A type class for total orderings: a comparison function type, instances for primitives and dates, combinators to reverse, chain and derive orders for tuples, arrays and structs, and helpers (less-than, min, max, clamp, between) built on an order.

Module disposition: platform → a comparator function `(a: T, b: T) => number` passed to `toSorted`; `Intl.Collator` for text

Package fate: see package summary

## Exports (25)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Order` | interface | `platform` | `type Compare<T> = (a: T, b: T) => number` | Negative, zero or positive, as `sort` expects |
| `OrderTypeLambda` | interface | `not-needed` | Nothing to write; no higher-kinded types (G1 design stance) | HKT encoding |
| `make` | function | `platform` | `const byAge = (a: User, b: User) => a.age - b.age` | An arrow function is the instance |
| `String` | const | `platform` | `(a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)`, or `new Intl.Collator().compare` for display order | Code-unit vs locale order: pick deliberately |
| `Number` | const | `platform` | `(a: number, b: number) => a - b` | Classic |
| `Boolean` | const | `platform` | `(a: boolean, b: boolean) => Number(a) - Number(b)` | `false` before `true` |
| `BigInt` | const | `platform` | `(a: bigint, b: bigint) => (a < b ? -1 : a > b ? 1 : 0)` | Subtraction would return a bigint |
| `flip` | function | `platform` | `(a, b) => cmp(b, a)` | Swap the arguments |
| `combine` | const | `platform` | `(a, b) => byLast(a, b) \|\| byFirst(a, b)` | First non-zero wins |
| `alwaysEqual` | function | `platform` | `() => 0` | Constant comparator |
| `combineAll` | function | `platform` | `(a, b) => { for (const c of cmps) { const r = c(a, b); if (r !== 0) return r; } return 0; }` | Loop, or a chain of `\|\|` |
| `mapInput` | const | `platform` | `(a: User, b: User) => a.age - b.age` | Compare by a key: read the key inside the comparator |
| `Date` | const | `platform` | `(a: Date, b: Date) => a.getTime() - b.getTime()` | `Temporal.Instant.compare` for Temporal values Node 24 (C-02; floor is Node ≥ 24, DL-36): no native `Temporal`; use ms numbers and `Date`, or opt in to `temporal-polyfill`. |
| `Tuple` | function | `platform` | `(a, b) => cmp0(a[0], b[0]) \|\| cmp1(a[1], b[1])` | Position by position |
| `Array` | re-export | `platform` | `(a, b) => { for (let i = 0; i < Math.min(a.length, b.length); i++) { const r = cmp(a[i], b[i]); if (r) return r; } return a.length - b.length; }` | Lexicographic, shorter first |
| `Struct` | function | `platform` | `(a, b) => a.last.localeCompare(b.last) \|\| a.age - b.age` | Field by field, in the order written |
| `isLessThan` | const | `platform` | `cmp(a, b) < 0` | Operator on the result |
| `isGreaterThan` | const | `platform` | `cmp(a, b) > 0` | Operator on the result |
| `isLessThanOrEqualTo` | const | `platform` | `cmp(a, b) <= 0` | Operator on the result |
| `isGreaterThanOrEqualTo` | const | `platform` | `cmp(a, b) >= 0` | Operator on the result |
| `min` | const | `platform` | `cmp(a, b) <= 0 ? a : b` | Conditional |
| `max` | const | `platform` | `cmp(a, b) >= 0 ? a : b` | Conditional |
| `clamp` | const | `platform` | `cmp(x, lo) < 0 ? lo : cmp(x, hi) > 0 ? hi : x` | Conditional |
| `isBetween` | const | `platform` | `cmp(x, lo) >= 0 && cmp(x, hi) <= 0` | Expression |
| `makeReducer` | function | `platform` | `(a, b) => { for (const c of cmps) { const r = c(a, b); if (r !== 0) return r; } return 0; }` | Folding orders is the `combineAll` loop |

## You already have this

`Array.prototype.sort` has taken a comparator since 1997. This is that comparator, with a type-lambda.

**The platform already does it** (`platform`, 24)

- `Order.Order` → `type Compare<T> = (a: T, b: T) => number`
- `Order.make` → `const byAge = (a: User, b: User) => a.age - b.age`
- `Order.String` → `(a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)`, or `new Intl.Collator().compare` for display order
- `Order.Number` → `(a: number, b: number) => a - b`
- `Order.Boolean` → `(a: boolean, b: boolean) => Number(a) - Number(b)`
- `Order.BigInt` → `(a: bigint, b: bigint) => (a < b ? -1 : a > b ? 1 : 0)`
- `Order.flip` → `(a, b) => cmp(b, a)`
- `Order.combine` → `(a, b) => byLast(a, b) || byFirst(a, b)`
- `Order.alwaysEqual` → `() => 0`
- `Order.combineAll` → `(a, b) => { for (const c of cmps) { const r = c(a, b); if (r !== 0) return r; } return 0; }`
- `Order.mapInput` → `(a: User, b: User) => a.age - b.age`
- `Order.Date` → `(a: Date, b: Date) => a.getTime() - b.getTime()`
- `Order.Tuple` → `(a, b) => cmp0(a[0], b[0]) || cmp1(a[1], b[1])`
- `Order.Array` → `(a, b) => { for (let i = 0; i < Math.min(a.length, b.length); i++) { const r = cmp(a[i], b[i]); if (r) return r; } return a.length - b.length; }`
- `Order.Struct` → `(a, b) => a.last.localeCompare(b.last) || a.age - b.age`
- `Order.isLessThan` → `cmp(a, b) < 0`
- `Order.isGreaterThan` → `cmp(a, b) > 0`
- `Order.isLessThanOrEqualTo` → `cmp(a, b) <= 0`
- `Order.isGreaterThanOrEqualTo` → `cmp(a, b) >= 0`
- `Order.min` → `cmp(a, b) <= 0 ? a : b`
- `Order.max` → `cmp(a, b) >= 0 ? a : b`
- `Order.clamp` → `cmp(x, lo) < 0 ? lo : cmp(x, hi) > 0 ? hi : x`
- `Order.isBetween` → `cmp(x, lo) >= 0 && cmp(x, hi) <= 0`
- `Order.makeReducer` → `(a, b) => { for (const c of cmps) { const r = c(a, b); if (r !== 0) return r; } return 0; }`

**The concept is gone; write this instead** (`not-needed`, 1)

- `Order.OrderTypeLambda` → Nothing to write; no higher-kinded types (G1 design stance)

## Use these instead

Optional. The comparator protocol is part of the language.

- Nothing to install: `(a, b) => a - b`, `a.localeCompare(b)`, `new Intl.Collator(locale).compare`, `xs.toSorted(cmp)`, `||` to chain
- [es-toolkit](https://www.npmjs.com/package/es-toolkit): `sortBy`, `orderBy`, `minBy`, `maxBy`. Fits because: plain functions over arrays, tree-shakable, no instance objects to pass around

## Notes and gaps

- Same answer as Equivalence and Combiner in batch C08: the type class becomes a plain function. An "instance" is a comparator; "deriving" one is writing a two-line arrow function.
- Chaining orders: `const byName = (a: User, b: User) => a.last.localeCompare(b.last) || a.first.localeCompare(b.first)`. Reversing: swap the arguments or negate.
- Text ordering for people uses `Intl.Collator` (locale, numeric, case options); `localeCompare` and `<` on strings give code-unit or default-locale order.
- better-effect APIs that need an order take a comparator or a key function as an option; none of them takes an instance object (DL-04).

---
<!-- file: api/packages/effect/Ordering.md -->

# packages/effect/Ordering → better-effect

Upstream purpose: The three-valued result of a comparison (-1, 0, 1) with helpers to reverse it, branch on it and combine several results so the first non-zero one wins.

Module disposition: platform → the number returned by a comparator (`negative | 0 | positive`), as `Array.prototype.sort` defines it

Package fate: see package summary

## Exports (4)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Ordering` | type | `platform` | `number` (or `-1 \| 0 \| 1` after `Math.sign`) | Comparator result |
| `reverse` | const | `platform` | `-o` | Unary minus |
| `match` | const | `platform` | `o < 0 ? onLess() : o > 0 ? onGreater() : onEqual()` | Conditional expression |
| `Reducer` | const | `platform` | `byLast(a, b) \|\| byFirst(a, b)` | `\|\|` keeps the first non-zero result |

## You already have this

A module for the numbers minus one, zero and one.

**The platform already does it** (`platform`, 4)

- `Ordering.Ordering` → `number` (or `-1 | 0 | 1` after `Math.sign`)
- `Ordering.reverse` → `-o`
- `Ordering.match` → `o < 0 ? onLess() : o > 0 ? onGreater() : onEqual()`
- `Ordering.Reducer` → `byLast(a, b) || byFirst(a, b)`

## Use these instead

Optional. Three integers rarely need a dependency.

- Nothing to install: `Math.sign`, unary `-`, `||`

## Notes and gaps

- JavaScript comparators may return any negative or positive number, not only -1 and 1. Normalise with `Math.sign(n)` if exact values matter.
- Combining comparisons ("by last name, then by first name") is `byLast(a, b) || byFirst(a, b)`: `||` returns the first non-zero result.

---
<!-- file: api/packages/effect/PartitionedSemaphore.md -->

# packages/effect/PartitionedSemaphore → better-effect

Upstream purpose: A semaphore with one shared pool of permits whose waiters are grouped by a partition key and served round-robin across the groups, so a key with a long backlog cannot starve the others.

Module disposition: new-in-be → `@better-effect/sync` `semaphore(n)` with a `partition` option on `acquire` (proposal N-C10-01)

Package fate: see package summary

## Exports (14)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `PartitionedTypeId` | const | `not-needed` | Nothing to write; `const sem = semaphore(10)` is typed where it is created | No runtime type-id brands |
| `isPartitionedSemaphore` | const | `not-needed` | Nothing to write; `const sem = semaphore(10)` is typed where it is created | No brand to test |
| `PartitionedTypeId` | type | `not-needed` | Nothing to write; `const sem = semaphore(10)` is typed where it is created | No runtime type-id brands |
| `PartitionedSemaphore` | interface | `new-in-be` | `@better-effect/sync` `Semaphore` (the same type as the plain semaphore) | N-C10-01; partitioning is an option on `acquire`, not a second type |
| `Partitioned` | interface | `new-in-be` | `@better-effect/sync` `Semaphore` | N-C10-01; upstream's alias has no counterpart |
| `makeUnsafe` | const | `new-in-be` | `const sem = semaphore(10)` | N-C10-01; construction is synchronous, so one constructor |
| `make` | const | `new-in-be` | `const sem = semaphore(10)` | N-C10-01 |
| `available` | const | `package` | `sem.available` | Plain getter on the `@better-effect/sync` semaphore |
| `capacity` | const | `package` | `sem.capacity` | Plain getter |
| `take` | const | `new-in-be` | `const permit = await sem.acquire({ partition: tenantId, permits: 2, signal })` | N-C10-01; returns a `Disposable` permit |
| `release` | const | `package` | `permit[Symbol.dispose]()`; normally implicit at the end of a `using` block | Release is disposal (CC-05) |
| `withPermits` | const | `new-in-be` | `using permit = await sem.acquire({ partition: tenantId, permits: 2, signal }); return use(op);` | N-C10-01; no combinator form, the block is the critical section |
| `withPermit` | const | `new-in-be` | `using permit = await sem.acquire({ partition: tenantId, signal }); return use(op);` | N-C10-01 |
| `withPermitsIfAvailable` | const | `new-in-be` | `using permit = sem.tryAcquire({ partition: tenantId, permits: 2 }); if (permit === undefined) return undefined; return use(op);` | N-C10-01; `undefined` instead of Option |

## You already have this

A semaphore that takes turns. The fairness is worth keeping; the second type is not.

**The concept is gone; write this instead** (`not-needed`, 3)

- `PartitionedSemaphore.PartitionedTypeId` → Nothing to write; `const sem = semaphore(10)` is typed where it is created
- `PartitionedSemaphore.isPartitionedSemaphore` → Nothing to write; `const sem = semaphore(10)` is typed where it is created
- `PartitionedSemaphore.PartitionedTypeId` → Nothing to write; `const sem = semaphore(10)` is typed where it is created

## Notes and gaps

- Proposal N-C10-01 (new-in-be): fair partitioning as an option of the existing `@better-effect/sync` `semaphore`, not a second primitive (DL-04: one way per concept). `const sem = semaphore(10)`; `await using permit = await sem.acquire({ partition: tenantId, permits: 1, signal })`. Waiters without a partition share one default partition; when permits free up, partitions with waiters are served round-robin. Rationale: multi-tenant workers (Zephyr's case) need "N concurrent uploads in total, shared fairly between tenants", and a `Map` of per-key semaphores cannot express a shared total.
- Assumed `semaphore` shape (G2 names the primitive but not its methods; to confirm in the `@better-effect/sync` design): `semaphore(permits)` returns `{ acquire(opts?): Promise<Disposable>, tryAcquire(opts?): Disposable | undefined, available: number, capacity: number }`. The permit is released by disposal (`using`, CC-05), so there is no public `release` to forget or call twice. `acquire` rejects when `signal` aborts (CC-02).
- The provisional row in batch C09's index asked "keyed option on `semaphore`?". This file answers it as a proposal. The alternative (a `Map<K, Semaphore>` in user code) gives per-key limits, which is a different guarantee: it caps each key but not the total.
- Sketch (example only): `const upload = (tenant: string, file: File) => op<{ errors: UploadFailed; deps: { sem: Semaphore; store: Store } }>('upload')(async ({ deps, signal, use }) => { await using permit = await deps.sem.acquire({ partition: tenant, signal }); return use(putFile(file)); })`.

---
<!-- file: api/packages/effect/Path.md -->

# packages/effect/Path → better-effect

Upstream purpose: File-path manipulation as an injectable service: join, resolve, normalize, relative, parse/format, basename/dirname/extname, conversion to and from file URLs and a "resolve but stay inside this root" helper, with a POSIX implementation as the default layer.

Module disposition: platform → `node:path` (available on Node, Bun, Deno and Cloudflare Workers with Node compatibility), `node:url` for file URLs, `URL` for web paths

Package fate: see package summary

## Exports (6)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `TypeId` | const | `not-needed` | Nothing to write; `node:path` is a module, not a branded service | No runtime type-id brands |
| `Path` | interface | `platform` | `typeof import('node:path')` if a type is ever needed | The module is the interface |
| `Path` | namespace | `platform` | `path.ParsedPath` (`{ root, dir, base, ext, name }`) | Same fields as upstream's parsed type |
| `Path` | const | `platform` | `import path from 'node:path'` | An import, not a service lookup |
| `make` | const | `not-needed` | Nothing to write; to force POSIX semantics use `path.posix`, for Windows `path.win32` | No service to construct |
| `layer` | const | `not-needed` | `import path from 'node:path'` | No layers; nothing to provide |

## You already have this

`node:path`, behind a service tag, so that joining two strings can have a dependency graph.

**The platform already does it** (`platform`, 3)

- `Path.Path` → `typeof import('node:path')` if a type is ever needed
- `Path.Path` → `path.ParsedPath` (`{ root, dir, base, ext, name }`)
- `Path.Path` → `import path from 'node:path'`

**The concept is gone; write this instead** (`not-needed`, 3)

- `Path.TypeId` → Nothing to write; `node:path` is a module, not a branded service
- `Path.make` → Nothing to write; to force POSIX semantics use `path.posix`, for Windows `path.win32`
- `Path.layer` → `import path from 'node:path'`

## Use these instead

Optional. Path functions are pure string functions and already in the runtime.

- Nothing to install: `import path from 'node:path'` (`path.posix` for portable output), `fileURLToPath` / `pathToFileURL` from `node:url`, `new URL(rel, base)`
- [pathe](https://www.npmjs.com/package/pathe): `node:path` API with forward slashes on every OS, no Node built-ins. Fits because: runs on edge runtimes and in browsers where `node:path` is missing; pure functions

## Notes and gaps

- Path functions are pure and synchronous, so they are not a dependency: import and call. They never appear in an op's `deps` (CC-03 is for things a test would fake; nobody fakes `join`).
- `resolveWithin` (reject a path that escapes its root) is the one export worth keeping as a snippet, because getting it wrong is a path-traversal bug: `const inside = (root: string, input: string) => { const p = path.resolve(root, input); return p === root || p.startsWith(root + path.sep) ? p : undefined; }`. It does not resolve symlinks; use `fs.realpath` first when that matters.
- The two effectful members upstream (`fromFileUrl`, `toFileUrl`) fail with a typed bad-argument error. `fileURLToPath` throws a `TypeError` for a non-file URL: check `url.protocol === 'file:'` first, or let it be a defect (DL-27).
- If Q-C09-03 (the process-main recipe (`airlocks/main.ts`)) is accepted, paths stay out of it: there is nothing to lift into an `Op`.

---
<!-- file: api/packages/effect/PathFilter.md -->

# packages/effect/PathFilter → better-effect

Upstream purpose: An ordered list of include and exclude rules over slash-separated relative paths (gitignore-style, later rules win), with constructors from patterns, combination and restriction of filters, and evaluation of a path to "excluded", "included" or "undecided".

Module disposition: out-of-scope → a gitignore-rule library or a glob matcher chosen by the application (same answer as IgnoreFile and Glob in batch C09)

Package fate: see package summary

## Exports (18)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `PathFilter` | interface | `out-of-scope` | `const ig = ignore().add(rules)` (an `Ignore` instance), or a predicate `(path: string) => boolean` | The library's matcher object |
| `PathMatcher` | interface | `out-of-scope` | `(path: string) => boolean`, e.g. `picomatch('**/*.map')` | A predicate |
| `ExcludeRule` | interface | `out-of-scope` | A pattern line: `'dist/'` | gitignore syntax |
| `IncludeRule` | interface | `out-of-scope` | A negated pattern line: `'!dist/keep.txt'` | gitignore syntax |
| `Rule` | type | `out-of-scope` | `string` (one pattern line) | Rules are text |
| `Match` | type | `out-of-scope` | `ig.test(path)` returning `{ ignored: boolean, unignored: boolean }` | Both false means no rule decided |
| `isPathFilter` | const | `not-needed` | Nothing to write; the matcher is created by your code and typed there | No runtime type-id brands |
| `Input` | type | `out-of-scope` | `string \| readonly string[]` accepted by `ignore().add(…)` | The library's own input type |
| `make` | const | `out-of-scope` | `const ig = ignore().add(['node_modules/', '*.log', '!important.log'])` | Later lines win |
| `empty` | const | `out-of-scope` | `ignore()` (ignores nothing), or `() => false` | Empty matcher |
| `fromInput` | const | `out-of-scope` | `ignore().add(input)` | Accepts a string of lines or an array |
| `select` | const | `out-of-scope` | `const isSelected = picomatch(['src/**', 'docs/**'])` then `paths.filter(isSelected)` | Keep-only is a positive glob match |
| `exclude` | const | `out-of-scope` | `ig.add('dist/')` | Add a pattern line |
| `include` | const | `out-of-scope` | `ig.add('!dist/keep.txt')` | Add a negated line |
| `concat` | const | `out-of-scope` | `ignore().add(rulesA).add(rulesB)` | Later rules take precedence |
| `restrict` | const | `out-of-scope` | `(p: string) => !a.ignores(p) && !b.ignores(p)` | Compose two predicates |
| `match` | const | `out-of-scope` | `ig.test('src/app.ts')` | Three-valued result |
| `excludes` | const | `out-of-scope` | `ig.ignores('src/app.ts')` | Boolean result |

## You already have this

Gitignore semantics, reimplemented one more time for good luck.

**The concept is gone; write this instead** (`not-needed`, 1)

- `PathFilter.isPathFilter` → Nothing to write; the matcher is created by your code and typed there

**Not ours to ship; use this** (`out-of-scope`, 17)

- `PathFilter.PathFilter` → `const ig = ignore().add(rules)` (an `Ignore` instance), or a predicate `(path: string) => boolean`
- `PathFilter.PathMatcher` → `(path: string) => boolean`, e.g. `picomatch('**/*.map')`
- `PathFilter.ExcludeRule` → A pattern line: `'dist/'`
- `PathFilter.IncludeRule` → A negated pattern line: `'!dist/keep.txt'`
- `PathFilter.Rule` → `string` (one pattern line)
- `PathFilter.Match` → `ig.test(path)` returning `{ ignored: boolean, unignored: boolean }`
- `PathFilter.Input` → `string | readonly string[]` accepted by `ignore().add(…)`
- `PathFilter.make` → `const ig = ignore().add(['node_modules/', '*.log', '!important.log'])`
- `PathFilter.empty` → `ignore()` (ignores nothing), or `() => false`
- `PathFilter.fromInput` → `ignore().add(input)`
- `PathFilter.select` → `const isSelected = picomatch(['src/**', 'docs/**'])` then `paths.filter(isSelected)`
- `PathFilter.exclude` → `ig.add('dist/')`
- `PathFilter.include` → `ig.add('!dist/keep.txt')`
- `PathFilter.concat` → `ignore().add(rulesA).add(rulesB)`
- `PathFilter.restrict` → `(p: string) => !a.ignores(p) && !b.ignores(p)`
- `PathFilter.match` → `ig.test('src/app.ts')`
- `PathFilter.excludes` → `ig.ignores('src/app.ts')`

## Use these instead

Deciding which files to skip is a solved problem with a reference implementation called git.

- Nothing to install: `path.matchesGlob(p, pattern)` (Node 24+) and `fs.promises.glob(pattern, { exclude })` for simple cases
- [ignore](https://www.npmjs.com/package/ignore): gitignore-spec rule matching (`ignore().add(rules).ignores(path)`). Fits because: the same later-rule-wins and negation semantics, a plain synchronous object, used by ESLint and Prettier
- [picomatch](https://www.npmjs.com/package/picomatch): fast glob matcher (`picomatch(patterns, { ignore })`). Fits because: compiles patterns to a predicate function you can pass anywhere

## Notes and gaps

- better-effect ships no file-selection rules (RC-3, DL-05). Tools that need them (a bundler plugin, a deploy uploader) take a library and wrap nothing: the matcher is a synchronous predicate.
- Mapping of concepts: an exclude rule is a pattern line; an include rule is a `!pattern` line; "later rules win" is the gitignore order rule; `concat` is adding more lines; `restrict` is `a(path) && !b.ignores(path)`.
- Upstream's three-valued result (excluded, included, undecided) is `ig.test(path)` in the `ignore` package, which returns `{ ignored, unignored }`.

---
<!-- file: api/packages/effect/Pipeable.md -->

# packages/effect/Pipeable → better-effect

Upstream purpose: The protocol behind upstream's `v.pipe()` method: an interface, a helper that applies a variadic list of functions left to right, and a prototype, base class and mixin for adding the method to your own types.

Module disposition: not-needed → call the function: `recover(timeout(op, 500), handlers)`; there is no `v.pipe()` (CC-08)

Package fate: see package summary

## Exports (6)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Pipeable` | interface | `not-needed` | Nothing to implement; values are passed to functions: `timeout(op, 500)` | No `v.pipe()` method on ops or data |
| `pipeArguments` | const | `not-needed` | `fns.reduce((acc, f) => f(acc), value)` if you really need to apply a list of functions | One line of `reduce` |
| `Prototype` | const | `not-needed` | Nothing to write; your classes do not need a `pipe` method | No protocol to implement |
| `Class` | const | `not-needed` | `class Money { … }` (no base class) | Same |
| `PipeableConstructor` | interface | `not-needed` | Nothing to write; there is no mixin to type | Same |
| `Mixin` | const | `not-needed` | `class Money { … }`; call `format(convert(m, 'EUR'))` | Same |

## You already have this

Infrastructure for applying functions to values, a feature some languages build in.

**The concept is gone; write this instead** (`not-needed`, 6)

- `Pipeable.Pipeable` → Nothing to implement; values are passed to functions: `timeout(op, 500)`
- `Pipeable.pipeArguments` → `fns.reduce((acc, f) => f(acc), value)` if you really need to apply a list of functions
- `Pipeable.Prototype` → Nothing to write; your classes do not need a `pipe` method
- `Pipeable.Class` → `class Money { … }` (no base class)
- `Pipeable.PipeableConstructor` → Nothing to write; there is no mixin to type
- `Pipeable.Mixin` → `class Money { … }`; call `format(convert(m, 'EUR'))`

## Use these instead

Optional. Function application is `f(x)`.

- Nothing to install: nested calls, or intermediate `const` names when a chain gets long

## Notes and gaps

- CC-08 bans data-first/data-last pairs, so combinators have one signature and take the op as their first argument. Without the dual form there is nothing for a `pipe` method to apply.
- Long chains read better with names than with either nesting or pipes: `const limited = timeout(charge, 5_000); const safe = recover(limited, { CardDeclined: … }); return use(safe);`. Each line has a hover type and a breakpoint (QG-02).
- Same answer as `pipe` and `flow` in the Function module (batch C09). If the TC39 pipeline operator ever ships, it will work with one-argument functions without any library support.

---
<!-- file: api/packages/effect/PlatformError.md -->

# packages/effect/PlatformError → better-effect

Upstream purpose: The shared error type of upstream's platform services (file system, path, process): a tagged error whose reason is either a bad argument or a system failure normalised into categories such as NotFound, PermissionDenied or AlreadyExists, with the module, method and path that failed.

Module disposition: core → application-defined `NamedError` errors created in the `mapError` argument of `airlock`, from the native error's `code` (linked to Q-C09-03)

Package fate: see package summary

## Exports (7)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `BadArgument` | class | `platform` | `throw new TypeError('path must be absolute')` | A wrong argument is a programming error, so a defect (DL-27), not a value in `E` |
| `SystemErrorTag` | type | `platform` | Node's `err.code` strings (`'ENOENT'`, `'EEXIST'`, `'EACCES'`, …) | The platform's own taxonomy; no second one |
| `SystemError` | class | `open` | Today: `class FsError extends NamedError('FsError')<{ code: string; path?: string; cause: unknown }> {}` in your project. Q-C09-03 | Does the process-main recipe (`airlocks/main.ts`) ship one tagged `FsError`, or does each project define its own? |
| `PlatformError` | class | `core` | `class FsError extends NamedError('FsError')<{ code: string; path?: string; cause: unknown }> {}` | `NamedError` from `@better-effect/core`; one flat class instead of a wrapper with a `reason` inside |
| `isPlatformError` | const | `platform` | `e instanceof FsError`, or `e.name === 'FsError'` | `NamedError` classes are plain classes |
| `systemError` | const | `open` | Today: `airlock({ classify: (e) => new FsError({ code: (e as NodeJS.ErrnoException).code ?? 'UNKNOWN', path: p, cause: e }) })((signal) => readFile(p, { signal }))`. Q-C09-03 | Same question: a shared `toFsError` mapper in the process-main recipe (`airlocks/main.ts`)? |
| `badArgument` | const | `platform` | `throw new TypeError('invalid file URL: ' + url)` | Defect |

## You already have this

`err.code === 'ENOENT'`, translated into a taxonomy and wrapped twice.

**The platform already does it** (`platform`, 4)

- `PlatformError.BadArgument` → `throw new TypeError('path must be absolute')`
- `PlatformError.SystemErrorTag` → Node's `err.code` strings (`'ENOENT'`, `'EEXIST'`, `'EACCES'`, …)
- `PlatformError.isPlatformError` → `e instanceof FsError`, or `e.name === 'FsError'`
- `PlatformError.badArgument` → `throw new TypeError('invalid file URL: ' + url)`

## Notes and gaps

- Platform calls reject with native errors that already carry what is needed: Node's `ErrnoException` has `code`, `syscall`, `path`; `fetch` rejects with `TypeError` or an `AbortError` `DOMException`. The lift is `airlock({ classify: (e) => new FsError({ code: (e as NodeJS.ErrnoException).code ?? 'UNKNOWN', path: p, cause: e }) })((signal) => readFile(p, { signal }))`.
- Which failures are expected is the application's call (CC-01). A missing config file may be `ConfigMissing` in `E`; a missing template shipped with the build is a defect and should just throw. A single library-wide error type cannot make that distinction, which is why none is in `@better-effect/core`.
- Q-C09-03 (raised in batch C09 at FileSystem) asks whether an the process-main recipe (`airlocks/main.ts`) should pre-lift `node:fs/promises` with one tagged `FsError { code, path, syscall }`. If yes, `SystemError`, `SystemErrorTag` and `systemError` map to that type; rows marked with the question follow the answer. Until then every project writes the five-line class below.
- Sketch (example only): `class FsError extends NamedError('FsError')<{ code: string; path?: string; cause: unknown }> {}` and `recover(readConfig(path), { FsError: (e) => (e.code === 'ENOENT' ? defaults : fail(e)) })`.
- Suggested mapping from upstream's categories to Node codes, for the codemod notes: NotFound `ENOENT`, AlreadyExists `EEXIST`, PermissionDenied `EACCES`/`EPERM`, Busy `EBUSY`, TimedOut `ETIMEDOUT`, BadResource `EBADF`, WouldBlock `EAGAIN`.

---
<!-- file: api/packages/effect/Pool.md -->

# packages/effect/Pool → better-effect

Upstream purpose: A generic scoped resource pool: keeps between a minimum and maximum number of items created by an acquire effect, lends them to callers for the duration of a scope (optionally several borrowers per item), replaces invalidated items, shrinks idle ones after a time-to-live and reports usage statistics.

Module disposition: open → Q-C10-02: ship a `pool` in `@better-effect/sync`, or rely on the pools that client libraries already have (today's answer: the client's own pool)

Package fate: see package summary

## Exports (15)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Pool` | interface | `open` | Today: the client's pool object (`pg.Pool`, `undici.Agent`) or `new Pool({ create, destroy, min, max })` from a generic pool library, held in deps. Q-C10-02 | Ship `@better-effect/sync` `pool(…)` or rely on client pools? |
| `Config` | interface | `open` | Today: the pool library's options object: `{ min: 2, max: 10, idleTimeoutMillis: 30_000, acquireTimeoutMillis: 5_000 }`. Q-C10-02 | Same question; under option (b) `{ acquire, min, max, idleTtl, validate }` |
| `Stats` | interface | `open` | Today: `{ used: pool.numUsed(), idle: pool.numFree(), pending: pool.numPendingAcquires() }`, reported through an OTel observable gauge. Q-C10-02 | Same question; under (b) `p.stats` |
| `State` | interface | `not-needed` | Nothing to write; pool internals are not part of any public API here | Upstream exports its internal mutable state type |
| `PoolItem` | interface | `not-needed` | Nothing to write; pool internals are not part of any public API here | Internal record per pooled value |
| `Strategy` | interface | `not-needed` | `{ min, max, idleTimeoutMillis }` options of the pool you use | Pluggable resize strategies collapse into three numbers |
| `isPool` | const | `not-needed` | Nothing to write; the pool is a typed dep created at the composition root | No runtime type-id brands |
| `make` | const | `open` | Today: `wire({ pool: () => new Pool({ create: openConn, destroy: (c) => c.close(), min: 10, max: 10 }) })`. Q-C10-02 | Fixed size = `min` equal to `max` |
| `makeWithTTL` | const | `open` | Today: `new Pool({ create: openConn, destroy: (c) => c.close(), min: 2, max: 10, idleTimeoutMillis: 60_000 })`. Q-C10-02 | Idle shrink is the library's `idleTimeoutMillis` |
| `makeWithStrategy` | const | `open` | Today: not available in generic pool libraries beyond min/max/idle; write the policy in `create`/`validate`. Q-C10-02 | Only relevant under option (b); likely left out even then |
| `get` | const | `open` | Today: `const conn = await pool.acquire().promise; try { … } finally { pool.release(conn); }`. Q-C10-02 | Under (b): `await using item = await p.get(signal)` |
| `use` | const | `open` | Today: the `withConn(body)` helper in the notes (acquire, `use(body(conn))`, release in `finally`). Q-C10-02 | Under (b): `p.use((item) => op)` or the `await using` lease |
| `invalidate` | const | `open` | Today: mark the item and let the pool drop it: `conn.broken = true; pool.release(conn)` with `validate: (c) => !c.broken` in the pool options. Q-C10-02 | Under (b): `lease.invalidate()` |
| `reserve` | const | `open` | Today: acquire and hold: `const conn = await pool.acquire().promise` with release registered through `resource(…)` in the scope. Q-C10-02 | Exclusive lease for a transaction or pinned session |
| `stats` | const | `open` | Today: `pool.numUsed()`, `pool.numFree()`, `pool.numPendingAcquires()`, `pool.numPendingCreates()`. Q-C10-02 | Under (b): `p.stats` snapshot |

## You already have this

A connection pool for people whose database driver, HTTP client and Redis client each already brought one.

**The concept is gone; write this instead** (`not-needed`, 4)

- `Pool.State` → Nothing to write; pool internals are not part of any public API here
- `Pool.PoolItem` → Nothing to write; pool internals are not part of any public API here
- `Pool.Strategy` → `{ min, max, idleTimeoutMillis }` options of the pool you use
- `Pool.isPool` → Nothing to write; the pool is a typed dep created at the composition root

## Use these instead

Until Q-C10-02 is answered, pooling is the client library's job, and it usually does it better because it knows the protocol.

- Nothing to install: the client's own pool: `new pg.Pool({ max })`, `new undici.Agent({ connections })`, the AWS SDK's keep-alive agent
- [tarn](https://www.npmjs.com/package/tarn): generic resource pool (`create`, `destroy`, `validate`, min/max, idle timeout). Fits because: promise-based, small, used under Knex; lifts into an op with one `airlock`
- [p-limit](https://www.npmjs.com/package/p-limit): cap concurrent use of one shared client. Fits because: when the "pool" is really a concurrency limit, which `semaphore` from `@better-effect/sync` also covers

## Notes and gaps

- Open question Q-C10-02 (carried over from the provisional `Pool` row in batch C09's index): does better-effect ship a resource pool? Options: (a) no pool; document "use the client's pool, or a generic pool library, and lift `acquire` with `airlock`" (consistent with DL-05 and PT-31 Native first); (b) `@better-effect/sync` `pool({ acquire, min, max, idleTtl, validate })` whose `await using item = await p.get(signal)` lease integrates with scopes, `AbortSignal` and typed acquire errors. Arguments for (b): typed acquisition failure in `E`, cancellation of a waiting borrower through `signal`, disposal with the composition root, and reuse of the lease shape already proposed for `keyed` (N-C09-04). Argument for (a): QG-01 surface, and most real pools are protocol-aware.
- Recommendation recorded for the discussion: (a) for 1.0, with the docs page showing the lift below; revisit if two or more recipes end up writing their own pool.
- What exists today without any new API: a fixed number of interchangeable items is `semaphore(n)` plus an array of free items; "one shared resource, limited concurrency" is `semaphore(n)` alone; "build lazily, share, drop when idle" is `lazy()` or `keyed()` in `@better-effect/wire`.
- Sketch of the lift (example only, generic pool library): `const withConn = <A, E>(body: (c: Conn) => Op<A, E, {}>) => op<{ errors: E | PoolTimeout }>('withConn')(async ({ use, fail, signal }) => { const c = await pool.acquire().promise.catch(() => fail(new PoolTimeout())); try { return await use(body(c)); } finally { pool.release(c); } })`.

---
<!-- file: api/packages/effect/Predicate.md -->

# packages/effect/Predicate → better-effect

Upstream purpose: Predicates and type guards as first-class values: the function types, a large set of ready-made guards for JavaScript types, guards for tuples, structs, properties and tags, and boolean combinators (not, and, or, xor, implies, every, some) over predicates.

Module disposition: platform → TypeScript type-guard functions `(x: unknown): x is T`, `typeof`, `instanceof`, `Array.isArray`, `in`, and the boolean operators

Package fate: see package summary

## Exports (52)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Predicate` | interface | `platform` | `(a: A) => boolean` | Function type |
| `PredicateTypeLambda` | interface | `not-needed` | Nothing to write; no higher-kinded types | HKT encoding |
| `Refinement` | interface | `platform` | `(a: A) => a is B` | Type-guard signature |
| `Predicate` | namespace | `platform` | `Parameters<typeof pred>[0]` | Utility type for the input |
| `Refinement` | namespace | `platform` | `T extends (x: any) => x is infer B ? B : never` | Conditional type for the narrowed output, if ever needed |
| `mapInput` | const | `platform` | `(u: User) => isAdult(u.age)` | Read the field inside the arrow |
| `isTupleOf` | const | `platform` | `xs.length === 3` | Narrows fixed-length tuple unions; add a guard signature if you need `[T, T, T]` |
| `isTupleOfAtLeast` | const | `platform` | `xs.length >= 2` | Same |
| `isTruthy` | function | `platform` | `Boolean(x)` or `!!x` | Built-in |
| `isSet` | function | `platform` | `x instanceof Set` | `instanceof` |
| `isMap` | function | `platform` | `x instanceof Map` | `instanceof` |
| `isString` | function | `platform` | `typeof x === 'string'` | `typeof` |
| `isNumber` | function | `platform` | `typeof x === 'number'` | `typeof` |
| `isBoolean` | function | `platform` | `typeof x === 'boolean'` | `typeof` |
| `isBigInt` | function | `platform` | `typeof x === 'bigint'` | `typeof` |
| `isSymbol` | function | `platform` | `typeof x === 'symbol'` | `typeof` |
| `isPropertyKey` | function | `platform` | `typeof x === 'string' \|\| typeof x === 'number' \|\| typeof x === 'symbol'` | Expression |
| `isFunction` | function | `platform` | `typeof x === 'function'` | `typeof` |
| `isUndefined` | function | `platform` | `x === undefined` | Operator |
| `isNotUndefined` | function | `platform` | `x !== undefined` | Operator; inferred as a guard in `filter` (TS 5.5+) |
| `isNull` | function | `platform` | `x === null` | Operator |
| `isNotNull` | function | `platform` | `x !== null` | Operator |
| `isNullish` | function | `platform` | `x == null` | Loose equality matches exactly `null` and `undefined` |
| `isNotNullish` | function | `platform` | `x != null` | Same |
| `isNever` | function | `platform` | `() => false` | Constant function |
| `isUnknown` | function | `platform` | `() => true` | Constant function |
| `isObjectOrArray` | function | `platform` | `typeof x === 'object' && x !== null` | Expression |
| `isObject` | function | `platform` | `typeof x === 'object' && x !== null && !Array.isArray(x)` | Expression |
| `isReadonlyObject` | function | `platform` | `typeof x === 'object' && x !== null && !Array.isArray(x)` | Same check; readonly is a type-level difference |
| `isObjectKeyword` | function | `platform` | `(typeof x === 'object' && x !== null) \|\| typeof x === 'function'` | Matches TypeScript's `object` type |
| `hasProperty` | const | `platform` | `typeof x === 'object' && x !== null && 'id' in x` | The `in` operator narrows |
| `isTagged` | const | `platform` | `x.name === 'NotFound'` (on unknown input: `hasTag(x, 'NotFound')` as a three-line guard) | For ops use `recover(op, { NotFound: … })` |
| `isError` | function | `platform` | `x instanceof Error` (`Error.isError(x)` across realms, ES2026) | Built-in |
| `isUint8Array` | function | `platform` | `x instanceof Uint8Array` | `instanceof` |
| `isDate` | function | `platform` | `x instanceof Date` | `instanceof` |
| `isIterable` | function | `platform` | `x != null && typeof (x as any)[Symbol.iterator] === 'function'` | Expression |
| `isPromise` | function | `platform` | `x instanceof Promise` | Same-realm native promises |
| `isPromiseLike` | function | `platform` | `typeof (x as any)?.then === 'function'` | Thenable check |
| `isRegExp` | function | `platform` | `x instanceof RegExp` | `instanceof` |
| `compose` | const | `platform` | `(x: unknown): x is Admin => isUser(x) && isAdmin(x)` | `&&` narrows left to right |
| `Tuple` | function | `standard` | `z.safeParse(z.tuple([z.string(), z.number()]), x).success` with a Standard Schema validator; by hand: `Array.isArray(x) && typeof x[0] === 'string' && typeof x[1] === 'number'` | Shape checks are validation |
| `Struct` | function | `standard` | `z.safeParse(z.object({ id: z.string(), age: z.number() }), x).success`; by hand: a named guard with `in` and `typeof` | Shape checks are validation |
| `not` | function | `platform` | `(x) => !pred(x)` | Operator |
| `or` | const | `platform` | `(x) => p(x) \|\| q(x)` | Operator |
| `and` | const | `platform` | `(x) => p(x) && q(x)` | Operator |
| `xor` | const | `platform` | `(x) => p(x) !== q(x)` | Inequality of booleans is XOR |
| `eqv` | const | `platform` | `(x) => p(x) === q(x)` | Equality of booleans |
| `implies` | const | `platform` | `(x) => !p(x) \|\| q(x)` | Material implication |
| `nor` | const | `platform` | `(x) => !(p(x) \|\| q(x))` | Operator |
| `nand` | const | `platform` | `(x) => !(p(x) && q(x))` | Operator |
| `every` | function | `platform` | `(x) => preds.every((p) => p(x))` | `Array.prototype.every` |
| `some` | function | `platform` | `(x) => preds.some((p) => p(x))` | `Array.prototype.some` |

## You already have this

`Predicate.isString`. For when `typeof x === 'string'` needed a namespace.

**The platform already does it** (`platform`, 49)

- `Predicate.Predicate` → `(a: A) => boolean`
- `Predicate.Refinement` → `(a: A) => a is B`
- `Predicate.Predicate` → `Parameters<typeof pred>[0]`
- `Predicate.Refinement` → `T extends (x: any) => x is infer B ? B : never`
- `Predicate.mapInput` → `(u: User) => isAdult(u.age)`
- `Predicate.isTupleOf` → `xs.length === 3`
- `Predicate.isTupleOfAtLeast` → `xs.length >= 2`
- `Predicate.isTruthy` → `Boolean(x)` or `!!x`
- `Predicate.isSet` → `x instanceof Set`
- `Predicate.isMap` → `x instanceof Map`
- `Predicate.isString` → `typeof x === 'string'`
- `Predicate.isNumber` → `typeof x === 'number'`
- `Predicate.isBoolean` → `typeof x === 'boolean'`
- `Predicate.isBigInt` → `typeof x === 'bigint'`
- `Predicate.isSymbol` → `typeof x === 'symbol'`
- `Predicate.isPropertyKey` → `typeof x === 'string' || typeof x === 'number' || typeof x === 'symbol'`
- `Predicate.isFunction` → `typeof x === 'function'`
- `Predicate.isUndefined` → `x === undefined`
- `Predicate.isNotUndefined` → `x !== undefined`
- `Predicate.isNull` → `x === null`
- `Predicate.isNotNull` → `x !== null`
- `Predicate.isNullish` → `x == null`
- `Predicate.isNotNullish` → `x != null`
- `Predicate.isNever` → `() => false`
- `Predicate.isUnknown` → `() => true`
- `Predicate.isObjectOrArray` → `typeof x === 'object' && x !== null`
- `Predicate.isObject` → `typeof x === 'object' && x !== null && !Array.isArray(x)`
- `Predicate.isReadonlyObject` → `typeof x === 'object' && x !== null && !Array.isArray(x)`
- `Predicate.isObjectKeyword` → `(typeof x === 'object' && x !== null) || typeof x === 'function'`
- `Predicate.hasProperty` → `typeof x === 'object' && x !== null && 'id' in x`
- `Predicate.isTagged` → `x.name === 'NotFound'` (on unknown input: `hasTag(x, 'NotFound')` as a three-line guard)
- `Predicate.isError` → `x instanceof Error` (`Error.isError(x)` across realms, ES2026)
- `Predicate.isUint8Array` → `x instanceof Uint8Array`
- `Predicate.isDate` → `x instanceof Date`
- `Predicate.isIterable` → `x != null && typeof (x as any)[Symbol.iterator] === 'function'`
- `Predicate.isPromise` → `x instanceof Promise`
- `Predicate.isPromiseLike` → `typeof (x as any)?.then === 'function'`
- `Predicate.isRegExp` → `x instanceof RegExp`
- `Predicate.compose` → `(x: unknown): x is Admin => isUser(x) && isAdmin(x)`
- `Predicate.not` → `(x) => !pred(x)`
- `Predicate.or` → `(x) => p(x) || q(x)`
- `Predicate.and` → `(x) => p(x) && q(x)`
- `Predicate.xor` → `(x) => p(x) !== q(x)`
- `Predicate.eqv` → `(x) => p(x) === q(x)`
- `Predicate.implies` → `(x) => !p(x) || q(x)`
- `Predicate.nor` → `(x) => !(p(x) || q(x))`
- `Predicate.nand` → `(x) => !(p(x) && q(x))`
- `Predicate.every` → `(x) => preds.every((p) => p(x))`
- `Predicate.some` → `(x) => preds.some((p) => p(x))`

**A standard already covers it** (`standard`, 2)

- `Predicate.Tuple` → `z.safeParse(z.tuple([z.string(), z.number()]), x).success` with a Standard Schema validator; by hand: `Array.isArray(x) && typeof x[0] === 'string' && typeof x[1] === 'number'`
- `Predicate.Struct` → `z.safeParse(z.object({ id: z.string(), age: z.number() }), x).success`; by hand: a named guard with `in` and `typeof`

**The concept is gone; write this instead** (`not-needed`, 1)

- `Predicate.PredicateTypeLambda` → Nothing to write; no higher-kinded types

## Use these instead

Optional. `typeof` and `instanceof` narrow by themselves; shapes belong to a validator.

- Nothing to install: `typeof`, `instanceof`, `Array.isArray`, `in`, `x is T` guards, `&&`, `||`, `!`
- [es-toolkit](https://www.npmjs.com/package/es-toolkit): `isPlainObject`, `isNil`, `isNotNil`, `isError`, `isPromise` and other guards. Fits because: tree-shakable plain functions for the few checks that are tedious to write
- [valibot](https://www.npmjs.com/package/valibot): schema validators with `z.safeParse(schema, x).success` guards. Fits because: Standard Schema compliant; object and tuple shapes are checked once at the boundary through `@better-effect/schema`

## Notes and gaps

- TypeScript narrows inline `typeof` / `instanceof` / `in` / equality checks with no helper. A named guard is worth writing only when the check repeats: `const isUser = (x: unknown): x is User => typeof x === 'object' && x !== null && 'id' in x`.
- Since TypeScript 5.5, an arrow like `(x) => x !== undefined` passed to `filter` is inferred as a type guard, which removes the main reason for `isNotUndefined`-style helpers.
- Structural guards (`Struct`, `Tuple`, `hasProperty` chains) are validation. For data crossing a boundary use the Standard Schema validator through `@better-effect/schema` `decode(schema)`; inside the program the types are already known.
- Predicate combinators are operators inside an arrow: `(x) => p(x) && !q(x)`. The combinator forms exist upstream to fit `pipe`; without `pipe` (CC-08) they have no job.
- `isTagged` remains a common need for error handling; for ops it is `recover(op, { Tag: … })`, for plain values `x.name === 'NotFound'`.

---
<!-- file: api/packages/effect/PrimaryKey.md -->

# packages/effect/PrimaryKey → better-effect

Upstream purpose: A one-method protocol: an object exposes a string primary key under a well-known symbol, which upstream's request cache, persistence and cluster modules use to identify it.

Module disposition: not-needed → an explicit key function option where a key is needed (`memo(op, { key })`, `batch(loader)`), or an `id` field

Package fate: see package summary

## Exports (4)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `symbol` | const | `not-needed` | Nothing to write; no well-known symbol to implement | Keys are passed as functions, not looked up on the value |
| `PrimaryKey` | interface | `not-needed` | `{ readonly id: string }`, or the option type `key: (x: T) => string` | A field or a function |
| `isPrimaryKey` | const | `not-needed` | `typeof x.id === 'string'` if a check is ever needed | No protocol to detect |
| `value` | const | `not-needed` | `x.id`, or `key(x)` | Property access |

## You already have this

A symbol whose whole job is to return `this.id`.

**The concept is gone; write this instead** (`not-needed`, 4)

- `PrimaryKey.symbol` → Nothing to write; no well-known symbol to implement
- `PrimaryKey.PrimaryKey` → `{ readonly id: string }`, or the option type `key: (x: T) => string`
- `PrimaryKey.isPrimaryKey` → `typeof x.id === 'string'` if a check is ever needed
- `PrimaryKey.value` → `x.id`, or `key(x)`

## Use these instead

Optional. A key is a string; a key function is an arrow.

- Nothing to install: an `id` field, a `key: (x) => string` option, `JSON.stringify` for composite keys (with fields in a fixed order)

## Notes and gaps

- better-effect APIs that need an identity take a function, never a protocol on the value (same reasoning as Equal and Hash in batch C09): `memo(loadUser, { key: (id) => id })`. Values stay plain data and need no methods.
- Composite keys: build the string where it is needed, e.g. a template string of tenant and id. Keep the order of parts fixed; do not rely on `JSON.stringify` of objects whose key order varies.

---
<!-- file: api/packages/effect/PubSub.md -->

# packages/effect/PubSub → better-effect

Upstream purpose: An in-memory broadcast hub: every message published is delivered to every current subscriber, each through its own scoped subscription queue, with bounded (backpressure), dropping, sliding and unbounded variants and an optional replay buffer for late subscribers.

Module disposition: new-in-be → `@better-effect/sync` `topic<T>({ capacity, overflow, replay })` with `publish` and `subscribe()` (proposal N-C10-02); `EventTarget` when no backpressure or async iteration is needed

Package fate: see package summary

## Exports (36)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `PubSub` | interface | `new-in-be` | `@better-effect/sync` `Topic<T>` returned by `topic<T>(…)` | N-C10-02 |
| `PubSub` | namespace | `not-needed` | Nothing to write; topic internals are not exported | Upstream exports its internal buffer and strategy interfaces |
| `isPubSub` | const | `not-needed` | Nothing to write; `const t = topic<Event>()` is typed where it is created | No runtime type-id brands |
| `isSubscription` | const | `not-needed` | Nothing to write; `using sub = t.subscribe()` is typed at the call | No runtime type-id brands |
| `Subscription` | interface | `new-in-be` | `Subscription<T>` returned by `t.subscribe()` | N-C10-02; its own type: `receive(signal)` and `drain(max)` keep their form until #284 |
| `make` | const | `not-needed` | `topic<Event>({ capacity: 256, overflow: 'slide' })` | No custom buffer implementations or strategy objects; three overflow modes |
| `bounded` | const | `new-in-be` | `topic<Event>({ capacity: 256 })` (`overflow: 'wait'` default) | N-C10-02; publisher waits for the slowest subscriber |
| `dropping` | const | `new-in-be` | `topic<Event>({ capacity: 256, overflow: 'drop' })` | N-C10-02; a full subscriber misses the new message |
| `sliding` | const | `new-in-be` | `topic<Event>({ capacity: 256, overflow: 'slide' })` | N-C10-02; a full subscriber loses its oldest message |
| `unbounded` | const | `new-in-be` | `topic<Event>(capacity)` | Always bounded (DL-109); the migration writes a large capacity |
| `makeAtomicBounded` | const | `not-needed` | `topic<Event>({ capacity: 256, replay: 10 })` | Internal buffer constructor; `replay` is an option of `topic` |
| `makeAtomicUnbounded` | const | `not-needed` | `topic<Event>({ capacity: Infinity, replay: 10 })` | Same |
| `capacity` | const | `new-in-be` | `t.capacity` | N-C10-02; getter |
| `size` | const | `new-in-be` | `sub.size` per subscription; `t.subscribers` for the count of subscribers | N-C10-02; there is no single shared buffer to measure |
| `sizeUnsafe` | const | `new-in-be` | `sub.size` | N-C10-02; one accessor |
| `isFull` | const | `new-in-be` | `sub.size >= t.capacity` | N-C10-02; fullness is per subscriber |
| `isEmpty` | const | `new-in-be` | `sub.size === 0` | N-C10-02 |
| `shutdown` | const | `new-in-be` | `t.close({ discard: true })` | N-C10-02; drops buffered messages and wakes waiters, as for `channel` |
| `end` | const | `new-in-be` | `await t.publish(last); t.close()` | N-C10-02; final message, then close |
| `endUnsafe` | const | `new-in-be` | `t.tryPublish(last); t.close()` | N-C10-02 |
| `isShutdown` | const | `new-in-be` | `t.closed` | N-C10-02; getter |
| `isShutdownUnsafe` | const | `new-in-be` | `t.closed` | N-C10-02; one accessor |
| `awaitShutdown` | const | `new-in-be` | `await t.done` | N-C10-02; promise settled on close |
| `publish` | const | `new-in-be` | `const delivered = await t.publish(event, signal)` | N-C10-02; `false` if closed or dropped for some subscriber |
| `publishUnsafe` | const | `new-in-be` | `const delivered = t.tryPublish(event)` | N-C10-02; never waits |
| `publishAll` | const | `new-in-be` | `for (const e of events) await t.publish(e, signal)` | N-C10-02; a loop |
| `subscribe` | const | `new-in-be` | `using sub = t.subscribe()` then `for await (const e of sub) …` | N-C10-02; unsubscribes on disposal |
| `take` | const | `new-in-be` | `const e = await sub.receive(signal)` | N-C10-02 |
| `takeAll` | const | `new-in-be` | `const first = await sub.receive(signal); const items = first === undefined ? [] : [first, ...sub.drain()]` | N-C10-02; same pattern as `channel` |
| `takeUpTo` | const | `new-in-be` | `const items = sub.drain(n)` | N-C10-02; does not wait |
| `takeBetween` | const | `new-in-be` | The `takeBetween` loop shown for Queue, on `sub` | N-C10-02; or `batch` from `@better-effect/stream` |
| `remaining` | const | `new-in-be` | `sub.size` | N-C10-02 |
| `remainingUnsafe` | const | `new-in-be` | `sub.size` | N-C10-02; one accessor |
| `BackPressureStrategy` | class | `not-needed` | `overflow: 'wait'` | A string option, not a class |
| `DroppingStrategy` | class | `not-needed` | `overflow: 'drop'` | Same |
| `SlidingStrategy` | class | `not-needed` | `overflow: 'slide'` | Same |

## You already have this

A queue that makes copies. Useful, and a different thing from a queue.

**The concept is gone; write this instead** (`not-needed`, 9)

- `PubSub.PubSub` → Nothing to write; topic internals are not exported
- `PubSub.isPubSub` → Nothing to write; `const t = topic<Event>()` is typed where it is created
- `PubSub.isSubscription` → Nothing to write; `using sub = t.subscribe()` is typed at the call
- `PubSub.make` → `topic<Event>({ capacity: 256, overflow: 'slide' })`
- `PubSub.makeAtomicBounded` → `topic<Event>({ capacity: 256, replay: 10 })`
- `PubSub.makeAtomicUnbounded` → `topic<Event>({ capacity: Infinity, replay: 10 })`
- `PubSub.BackPressureStrategy` → `overflow: 'wait'`
- `PubSub.DroppingStrategy` → `overflow: 'drop'`
- `PubSub.SlidingStrategy` → `overflow: 'slide'`

## Use these instead

Optional, for in-process events where nobody needs backpressure.

- Nothing to install: `EventTarget` / `CustomEvent` (every runtime in C-02), `BroadcastChannel` across workers and tabs
- [emittery](https://www.npmjs.com/package/emittery): async event emitter with typed events and `for await` over events. Fits because: promise-based, no dependencies; `emitter.events('name')` is an async iterator that works with `@better-effect/stream`
- [mitt](https://www.npmjs.com/package/mitt): 200-byte synchronous emitter. Fits because: when fire-and-forget callbacks are all that is needed

## Notes and gaps

- G1's parity table maps `Queue` and `PubSub` both to `channel`. A channel delivers each item to exactly one receiver; broadcast needs a buffer per subscriber and a rule for slow subscribers. That is a second primitive, so this file records a proposal instead of stretching `channel`.
- Proposal N-C10-02 (new-in-be): `@better-effect/sync` `topic<T>({ capacity, overflow, replay })`. `await t.publish(x, signal)` delivers to every current subscription (waits under `overflow: 'wait'` until the slowest has room; `'slide'` and `'drop'` apply per subscriber). `using sub = t.subscribe()` returns a `Subscription<T>`, which reads like a channel (`receive`, `tryReceive`, `drain`, `for await`) and is unsubscribed on disposal (CC-05). `replay: n` gives a new subscriber the last `n` messages. `t.close()` ends every subscription after it drains. Rationale: fan-out with backpressure (config reloads, cache invalidation, live updates to several consumers) has no home in G2; `EventTarget` has neither backpressure nor async iteration nor disposal.
- A `Subscription<T>` reads like a channel (see Queue), so everything said there about `receive`, `drain`, `for await` and `@better-effect/stream` applies.
- Subscribing is synchronous and scoped by `using`; a message published before `subscribe()` returns is not seen unless `replay` covers it. This matches upstream, where the subscription must exist before the publish.
- Upstream's pluggable "atomic" implementations and strategy classes are internal building blocks that it exports. The proposal exposes three overflow modes as a string option, like `channel`.
- Typed failure of a topic (Q-C10-03) is decided: a topic only closes, DL-103.

---
<!-- file: api/packages/effect/Pull.md -->

# packages/effect/Pull → better-effect

Upstream purpose: The low-level "pull one step" protocol under upstream's Channel and Stream: an effect that yields the next value, fails with a typed error, or signals completion through a special done-failure, with helpers to detect, filter and handle that completion marker inside a cause.

Module disposition: not-needed → the iterator protocol: `await iterator.next()` returns `{ done, value }`; `for await` consumes it

Package fate: see package summary

## Exports (15)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Pull` | interface | `platform` | `() => Promise<IteratorResult<T, Leftover>>` (i.e. `iterator.next`) | The pull step of the iterator protocol |
| `Success` | type | `platform` | `T` in `AsyncIterator<T, L>` | Type parameter |
| `Error` | type | `not-needed` | Nothing to write today; a stream's typed failure type is decided by Q-C08-10 | Async iterators have no typed error parameter |
| `Leftover` | type | `platform` | `L` in `AsyncIterator<T, L>` (`TReturn`) | Type parameter |
| `Services` | type | `not-needed` | Nothing to write; an iterator closes over what it needs, or the op that creates it declares `deps` | No requirements channel on a pull step |
| `ExcludeDone` | type | `not-needed` | Nothing to write; completion is `done: true`, never a member of the error type | No done-marker to subtract |
| `catchDone` | const | `platform` | `const r = await it.next(); if (r.done) return onDone(r.value);` | Branch on the flag |
| `isDoneCause` | const | `platform` | `r.done` | Flag on the result |
| `isDoneFailure` | const | `platform` | `r.done` | Same |
| `filterDone` | const | `platform` | `r.done ? r.value : undefined` | The leftover, when finished |
| `filterDoneVoid` | const | `platform` | `r.done` | Same, ignoring the leftover |
| `filterNoDone` | const | `platform` | `try { … } catch (e) { /* a real failure; completion never arrives here */ }` | Errors and completion are already separate paths |
| `filterDoneLeftover` | const | `platform` | `r.done ? r.value : undefined` | Same as `filterDone` |
| `doneExitFromCause` | const | `platform` | `r.done ? { ok: true, value: r.value } : …` (completion is a normal result) | No Cause or Exit (CC-01) |
| `matchEffect` | const | `platform` | `try { const r = await it.next(); return r.done ? onDone(r.value) : onValue(r.value); } catch (e) { return onDefect(e); }` | Three outcomes, three branches |

## You already have this

`iterator.next()`, with the `done` flag moved into the error channel so it can be fished back out again.

**The platform already does it** (`platform`, 12)

- `Pull.Pull` → `() => Promise<IteratorResult<T, Leftover>>` (i.e. `iterator.next`)
- `Pull.Success` → `T` in `AsyncIterator<T, L>`
- `Pull.Leftover` → `L` in `AsyncIterator<T, L>` (`TReturn`)
- `Pull.catchDone` → `const r = await it.next(); if (r.done) return onDone(r.value);`
- `Pull.isDoneCause` → `r.done`
- `Pull.isDoneFailure` → `r.done`
- `Pull.filterDone` → `r.done ? r.value : undefined`
- `Pull.filterDoneVoid` → `r.done`
- `Pull.filterNoDone` → `try { … } catch (e) { /* a real failure; completion never arrives here */ }`
- `Pull.filterDoneLeftover` → `r.done ? r.value : undefined`
- `Pull.doneExitFromCause` → `r.done ? { ok: true, value: r.value } : …` (completion is a normal result)
- `Pull.matchEffect` → `try { const r = await it.next(); return r.done ? onDone(r.value) : onValue(r.value); } catch (e) { return onDefect(e); }`

**The concept is gone; write this instead** (`not-needed`, 3)

- `Pull.Error` → Nothing to write today; a stream's typed failure type is decided by Q-C08-10
- `Pull.Services` → Nothing to write; an iterator closes over what it needs, or the op that creates it declares `deps`
- `Pull.ExcludeDone` → Nothing to write; completion is `done: true`, never a member of the error type

## Use these instead

Completion has been part of the iterator protocol since ES2015.

- Nothing to install: `AsyncIterator.next()` / `return()`, `for await…of`, async generators, `ReadableStreamDefaultReader.read()`
- [it-pushable](https://www.npmjs.com/package/it-pushable): push values into an async iterable from callbacks. Fits because: when a producer is callback-based and you need the pull side; plain async iteration, works with `@better-effect/stream`

## Notes and gaps

- `@better-effect/stream` is built on `AsyncIterable` and Web Streams (G1 parity table, DL-03). Their pull step already has three outcomes: a value (`{ done: false, value }`), completion (`{ done: true, value: leftover }`), and a throw. Nothing needs to be smuggled through an error channel.
- The "leftover" value upstream attaches to completion is the `value` of the final `{ done: true, value }` result, which is also the return value of an async generator.
- How an expected, typed failure travels through a stream is the open question Q-C08-10 from batch C08 (Channel). The rows below show today's answer under each option-neutral reading: a throw is a defect; typed failures are whatever Q-C08-10 decides.
- This module is plumbing for stream implementers. Application code should not need any of it; it is listed in full because the user rule is that nothing disappears from the docs.

---
<!-- file: api/packages/effect/Queue.md -->

# packages/effect/Queue → better-effect

Upstream purpose: An asynchronous in-memory queue between fibers with bounded, sliding, dropping and unbounded variants: producers offer (waiting when a bounded queue is full), consumers take one, several or all messages (waiting when empty), and the queue can be ended, failed with a typed error, or shut down.

Module disposition: package → `@better-effect/sync` `channel<T>({ capacity, overflow })` (G1 parity table)

Package fate: see package summary

## Exports (45)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `isQueue` | const | `not-needed` | Nothing to write; `const ch = channel<Job>({ capacity: 100 })` is typed where it is created | No runtime type-id brands |
| `isEnqueue` | const | `not-needed` | Nothing to write; the sender view is a compile-time type | No runtime type-id brands |
| `isDequeue` | const | `not-needed` | Nothing to write; the receiver view is a compile-time type | No runtime type-id brands |
| `asEnqueue` | const | `platform` | `const out: Sender<Job> = ch` where `type Sender<T> = Pick<Channel<T>, 'send' \| 'trySend' \| 'close'>` | Narrow by type annotation; no wrapper |
| `asDequeue` | const | `platform` | `const inbox: Receiver<Job> = ch` where `type Receiver<T> = Pick<Channel<T>, 'receive' \| 'tryReceive' \| 'drain' \| typeof Symbol.asyncIterator>` | Same |
| `Enqueue` | interface | `package` | `Sender<T>`: a `Pick` of `Channel<T>` from `@better-effect/sync` (or exported by it) | Write side |
| `Enqueue` | namespace | `not-needed` | Nothing to write; `T` is the only type parameter | Variance helpers |
| `Dequeue` | interface | `package` | `Receiver<T>`: a `Pick` of `Channel<T>`; also `AsyncIterable<T>` | Read side |
| `Dequeue` | namespace | `not-needed` | Nothing to write; `T` is the only type parameter | Variance helpers |
| `Queue` | interface | `package` | `Channel<T>` from `@better-effect/sync` | No typed failure parameter: channels only close (DL-103) |
| `Queue` | namespace | `not-needed` | Nothing to write; channel internals are not exported | Upstream exports its internal state types |
| `make` | const | `package` | `channel<Job>({ capacity: 100, overflow: 'wait' })` | One constructor with options |
| `bounded` | const | `package` | `channel<Job>({ capacity: 100 })` (`overflow: 'wait'` is the default) | Backpressure |
| `sliding` | const | `package` | `channel<Job>({ capacity: 100, overflow: 'slide' })` | Drops the oldest |
| `dropping` | const | `package` | `channel<Job>({ capacity: 100, overflow: 'drop' })` | Drops the newest |
| `unbounded` | const | `package` | `channel<Job>(capacity)` | Always bounded (DL-109); the migration writes a large capacity |
| `offer` | const | `package` | `const accepted = await ch.send(job, signal)` | Waits when full (`'wait'`); `false` if closed or dropped |
| `offerUnsafe` | const | `package` | `const accepted = ch.trySend(job)` | Never waits |
| `offerAll` | const | `package` | `for (const job of jobs) await ch.send(job, signal)` | A loop; stop on `false` to know what was left |
| `offerAllUnsafe` | const | `package` | `const rest = jobs.filter((job) => !ch.trySend(job))` | Returns what did not fit |
| `fail` | const | `package` | On a `channel<Result<Job, E>>`, in a producer op with `fail`, write `const failure = err(error);`. For zero-capacity slide: `if (!ch.close({ reason: failure })) return fail(error);` with no send. In every other case, in a distinct branch: `const sent = await ch.send(failure, { signal }); if (!ch.close(sent ? undefined : { reason: failure })) return fail(error);`. Determine slide from the options used to create the channel; the handle has no overflow getter | DL-103, DL-62: channels only close; see the note |
| `failCause` | const | `package` | For an expected failure use the `fail` row. Throw a defect in the producer so it reaches its scope | No Cause (CC-01); DL-103 |
| `failCauseUnsafe` | const | `package` | As the `fail` row, with the same two branches and `const sent = ch.trySend(failure);` in place of the awaited send. For an expected error use the same fallback. Throw a defect in the producer | DL-103, DL-62; see the note |
| `end` | const | `package` | `ch.close()` | Receivers drain the buffer, then `receive` resolves `undefined` and `for await` ends |
| `endUnsafe` | const | `package` | `ch.close()` | Already synchronous |
| `interrupt` | const | `package` | `ch.close()` | Graceful close: no new sends, buffered items still delivered |
| `shutdown` | const | `package` | `ch.close({ discard: true })` | Drops the buffer and wakes waiting senders and receivers |
| `shutdownUnsafe` | const | `package` | `ch.close({ discard: true })` | Already synchronous |
| `clear` | const | `package` | `const items = ch.drain()` | Returns what is buffered now, without waiting |
| `takeAll` | const | `package` | `const first = await ch.receive(signal); const items = first === undefined ? [] : [first, ...ch.drain()]` | Wait for one, then take the rest |
| `collect` | const | `platform` | `const items = await Array.fromAsync(ch)` | Reads until the channel is closed; ES2026 built-in |
| `takeN` | const | `package` | `const first = await ch.receive(signal); const items = first === undefined ? [] : [first, ...ch.drain(n - 1)]` | Up to `n`, at least one unless closed |
| `takeBetween` | const | `package` | `const items: Job[] = []; while (items.length < min) { const x = await ch.receive(signal); if (x === undefined) break; items.push(x, ...ch.drain(max - items.length - 1)); }` | A loop; or `batch` from `@better-effect/stream` |
| `take` | const | `package` | `const job = await ch.receive(signal)` | `undefined` once closed and drained |
| `poll` | const | `package` | `const job = ch.tryReceive()` | `undefined` instead of Option |
| `peek` | const | `package` | `const head = await ch.receive({ signal })` | No `peek` (DL-172(4)); keep the head in a variable |
| `takeUnsafe` | const | `package` | `const job = ch.tryReceive()` | Already synchronous |
| `flushUnsafe` | const | `not-needed` | Nothing to write; a waiting `receive` resolves as soon as an item is sent | Upstream batches wake-ups of waiting takers and exposes the manual trigger |
| `flush` | const | `not-needed` | Nothing to write; a waiting `receive` resolves as soon as an item is sent | Same |
| `await` | re-export | `package` | `await ch.done` | Promise that settles when the channel is closed and drained |
| `size` | const | `package` | `ch.size` | Getter |
| `isFull` | const | `package` | `ch.size >= ch.capacity` | Expression over two getters |
| `sizeUnsafe` | const | `package` | `ch.size` | One accessor, no safe/unsafe pair |
| `isFullUnsafe` | const | `package` | `ch.size >= ch.capacity` | Same |
| `into` | const | `package` | `group.spawn(op<{}>('pumpToChannel')(async ({ use }) => { try { await use(producer(ch)); } finally { ch.close(); } }))` | Run the producer as a child of the scope and close the channel when it finishes; channels only close (DL-103); for a typed failure, use the recipe of `fail` before the close |

## You already have this

Forty-five exports, of which a third are the same function again with `Unsafe` on the end.

**The platform already does it** (`platform`, 3)

- `Queue.asEnqueue` → `const out: Sender<Job> = ch` where `type Sender<T> = Pick<Channel<T>, 'send' | 'trySend' | 'close'>`
- `Queue.asDequeue` → `const inbox: Receiver<Job> = ch` where `type Receiver<T> = Pick<Channel<T>, 'receive' | 'tryReceive' | 'drain' | typeof Symbol.asyncIterator>`
- `Queue.collect` → `const items = await Array.fromAsync(ch)`

**The concept is gone; write this instead** (`not-needed`, 8)

- `Queue.isQueue` → Nothing to write; `const ch = channel<Job>({ capacity: 100 })` is typed where it is created
- `Queue.isEnqueue` → Nothing to write; the sender view is a compile-time type
- `Queue.isDequeue` → Nothing to write; the receiver view is a compile-time type
- `Queue.Enqueue` → Nothing to write; `T` is the only type parameter
- `Queue.Dequeue` → Nothing to write; `T` is the only type parameter
- `Queue.Queue` → Nothing to write; channel internals are not exported
- `Queue.flushUnsafe` → Nothing to write; a waiting `receive` resolves as soon as an item is sent
- `Queue.flush` → Nothing to write; a waiting `receive` resolves as soon as an item is sent

## Notes and gaps

- G1 parity table: `Queue` becomes `channel` (bounded, sliding, dropping) in `@better-effect/sync`. G2 names the primitive but not its methods, so this file uses an assumed shape, to confirm in the `@better-effect/sync` design: `const ch = channel<T>({ capacity: 100, overflow: 'wait' })` where `overflow` is `'wait'` (backpressure), `'slide'` (drop oldest) or `'drop'` (drop newest), and `capacity: Infinity` is unbounded. Methods: `await ch.send(x, signal)` (resolves `false` if closed or dropped), `ch.trySend(x)`, `await ch.receive(signal)` (resolves `undefined` once closed and drained), `ch.tryReceive()`, `ch.drain(max?)` (what is buffered now, as an array), `ch.close()`, getters `ch.size`, `ch.capacity`, `ch.closed`, promise `ch.done`. A channel is an `AsyncIterable<T>`, so `for await (const x of ch)` is the normal consumer and `@better-effect/stream` operators apply directly.
- One method per operation (DL-04, CC-08). Upstream's safe/unsafe pairs exist because the safe form returns an effect; here `trySend`, `tryReceive`, `drain`, `close` and the getters are plain synchronous calls, and only the two operations that can wait (`send`, `receive`) are async and take a `signal` (CC-02).
- Read-only and write-only views (`Enqueue`, `Dequeue`) are TypeScript `Pick` types over the same object; pass `ch as Sender<T>` to producers. No wrapper objects.
- DL-103 and DL-62. Channels only close. For a terminal failure have one producer own the last send and graceful close. Reserve a tagged failure reason for a refused item or zero-capacity slide. Full positive buffers under drop refuse both calls. Under wait, send waits and trySend refuses. Under slide, both accept and evict the oldest item. At zero, wait needs a receiver, trySend never waits, and drop refuses without a receiver. Zero slide can discard even on success, so close with the failure directly. A closed channel refuses new sends. A losing close leaves the first reason intact and the producer reports the failure. After reading all items, check the reason: handle `item.kind === "failure"` during iteration; after the end use `const r = ch.closeReason;` and `typeof r === "object" && r !== null && "kind" in r && r.kind === "failure" && "error" in r`. Handle `r.error` as unknown and validate it for the domain. The tag distinguishes `err(undefined)` from ordinary completion (DL-394). A channel read never fails with the reason. An aborted wait rejects, so propagate cancellation and close in `finally` (S-sync-07, BP-04).
- Shutdown versus end: upstream distinguishes "end" (consumers drain, then see completion) from "shutdown" (discard the buffer, wake everyone now). Assumed mapping: `ch.close()` is "end"; `ch.close({ discard: true })` is "shutdown". Waiting senders and receivers of a discarded channel resolve `false` / `undefined`; they are not rejected.
- Batch takes (`takeN`, `takeBetween`) are a short loop over `receive` plus `drain`; they are not separate methods in the assumed shape. If `@better-effect/stream` gets `batch(stream, { size, maxWait })` (listed in N-C08-05), that is the better tool for "up to N or every 50 ms".
- For work queues with concurrency limits (process jobs, at most 5 at a time) the usual answer is not a channel at all: `all(jobs.map(run), { concurrency: 5 })` inside a scope.

---
<!-- file: api/packages/effect/Random.md -->

# packages/effect/Random → better-effect

Upstream purpose: A replaceable pseudo-random number service: next float, boolean, integer, number or integer in a range, shuffling an iterable, choosing an element, and running an effect with a fixed seed for reproducible output.

Module disposition: platform → `Math.random()` for non-security randomness, `crypto.getRandomValues` / `crypto.randomUUID` for anything security-relevant; seeding for tests is Q-C10-05

Package fate: see package summary

## Exports (10)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Random` | interface | `open` | Today: `type Random = () => number` as a declared dep where reproducibility matters. Q-C10-05 | Ambient `random()` on the context, like `now()`? ⚑ D-09 (user-owned, open): ambient random as a run option, `run(op, deps, { random: seeded(42) })`. |
| `Random` | const | `open` | Today: `Math.random` passed in deps: `run(op, { random: Math.random })`; tests pass `() => 0.5` or a seeded generator. Q-C10-05 | Same question ⚑ D-09 (user-owned, open): ambient random as a run option, `run(op, deps, { random: seeded(42) })`. |
| `next` | const | `platform` | `Math.random()` | Float in [0, 1) |
| `nextBoolean` | const | `platform` | `Math.random() < 0.5` | Expression |
| `nextInt` | const | `platform` | `crypto.getRandomValues(new Uint32Array(1))[0]`, or `Math.floor(Math.random() * Number.MAX_SAFE_INTEGER)` | Decide the range you actually need |
| `nextBetween` | const | `platform` | `min + Math.random() * (max - min)` | Float in [min, max) |
| `nextIntBetween` | const | `platform` | `Math.floor(Math.random() * (max - min + 1)) + min` (inclusive), or `crypto.randomInt(min, max + 1)` on Node | State whether `max` is inclusive at the call site |
| `shuffle` | const | `platform` | `const a = [...xs]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }` | Fisher–Yates on a copy; not `sort(() => Math.random() - 0.5)` |
| `choice` | const | `platform` | `xs[Math.floor(Math.random() * xs.length)]` (`undefined` when empty) | Index expression |
| `withSeed` | const | `open` | Today: pass a seeded generator in deps for that run: `run(op, { ...deps, random: seeded(42) })`. Q-C10-05 | Under an ambient random: `run(op, deps, { random: seeded(42) })` and a `@better-effect/test` helper ⚑ D-09 (user-owned, open): ambient random as a run option, `run(op, deps, { random: seeded(42) })`. |

## You already have this

`Math.random()`, promoted to a service so it can be provided.

**The platform already does it** (`platform`, 7)

- `Random.next` → `Math.random()`
- `Random.nextBoolean` → `Math.random() < 0.5`
- `Random.nextInt` → `crypto.getRandomValues(new Uint32Array(1))[0]`, or `Math.floor(Math.random() * Number.MAX_SAFE_INTEGER)`
- `Random.nextBetween` → `min + Math.random() * (max - min)`
- `Random.nextIntBetween` → `Math.floor(Math.random() * (max - min + 1)) + min` (inclusive), or `crypto.randomInt(min, max + 1)` on Node
- `Random.shuffle` → `const a = [...xs]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }`
- `Random.choice` → `xs[Math.floor(Math.random() * xs.length)]` (`undefined` when empty)

## Use these instead

Optional. Two random sources are built in; a seeded generator is the only thing to install.

- Nothing to install: `Math.random()`, `crypto.getRandomValues(new Uint32Array(1))`, `crypto.randomUUID()`, `crypto.randomInt(min, max)` on Node
- [pure-rand](https://www.npmjs.com/package/pure-rand): seedable, fast pseudo-random generators with unbiased integer ranges. Fits because: pure functions and explicit generator state; the engine under fast-check, so property tests and app code can share a seed
- [es-toolkit](https://www.npmjs.com/package/es-toolkit): `shuffle`, `sample`, `random`, `randomInt` helpers. Fits because: plain functions for the three lines people get subtly wrong (Fisher–Yates, range bias)

## Notes and gaps

- Randomness is not in G2's ambient context (only `signal`, `now`, `sleep`), and G1's parity table has no row for `Random`. Today the answer is the platform. Code that must be reproducible takes a `random: () => number` function in its deps, and tests pass a seeded or constant one.
- Open question Q-C10-05 (first raised without an id in page batch P01, "control flow" page, and in batch C09's provisional `Random` row): should the op context carry an ambient `random()` next to `now()` and `sleep()`, overridable per `run` and seeded by `@better-effect/test`? For: `@better-effect/schedule`'s default policy is jittered backoff (PT-20), so retry timing is nondeterministic in tests unless jitter can be pinned; the clock got the same treatment for the same reason (B-03, DL-08). Against: one more ambient value in a core capped at 60 exports (QG-01), and a `random` dep is three lines. A middle option: no ambient random in `@better-effect/core`, but `retry`'s policy takes `{ random }` and `@better-effect/test` supplies a seeded one.
- Security: `Math.random()` and any seeded generator are predictable. Tokens, ids and secrets use `crypto.getRandomValues` or `crypto.randomUUID`, whatever Q-C10-05 decides. An ambient `random()` must be documented as non-cryptographic.
- Integer ranges: `Math.floor(Math.random() * (max - min + 1)) + min` is fine for UI and jitter and slightly biased for huge ranges; `crypto.randomInt` (Node) or a library is the unbiased form.

---
<!-- file: api/packages/effect/Rational.md -->

# packages/effect/Rational → better-effect

Upstream purpose: Exact rational numbers as a reduced pair of bigint numerator and denominator, with construction from bigint, number, decimal and string, exact arithmetic including powers and roots where they are exact, comparison, predicates and conversion back to number, decimal and text.

Module disposition: out-of-scope → a rational-number library chosen by the application, or a `{ num: bigint; den: bigint }` pair with five small functions; better-effect ships no numeric types

Package fate: see package summary

## Exports (42)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `Rational` | interface | `out-of-scope` | `Fraction` from the library, or `type Q = { num: bigint; den: bigint }` | Data model of an area better-effect does not provide |
| `isRational` | const | `out-of-scope` | `x instanceof Fraction` | Class check from the library |
| `make` | const | `out-of-scope` | `d === 0n ? undefined : new Fraction(n, d)` | Zero denominator is visible at the call |
| `makeUnsafe` | const | `out-of-scope` | `new Fraction(n, d)` | Throws on a zero denominator |
| `fromBigInt` | const | `out-of-scope` | `new Fraction(n)` / `{ num: n, den: 1n }` | Whole number |
| `fromBigDecimal` | const | `out-of-scope` | `new Fraction(decimal.toString())` | Go through the decimal string; exact |
| `fromNumber` | const | `out-of-scope` | `Number.isFinite(x) ? new Fraction(x) : undefined` | A float becomes the fraction of its binary value or a close approximation, depending on the library; prefer strings |
| `fromNumberUnsafe` | const | `out-of-scope` | `new Fraction(x)` | Throws on `NaN` / `Infinity` |
| `fromString` | const | `out-of-scope` | `try { return new Fraction('3/4'); } catch { return undefined; }` | For external input, validate with a schema first |
| `fromStringUnsafe` | const | `out-of-scope` | `new Fraction('3/4')` | Throws on malformed text |
| `sum` | const | `out-of-scope` | `a.add(b)` | Library method |
| `sumAll` | const | `out-of-scope` | `xs.reduce((acc, x) => acc.add(x), new Fraction(0))` | `reduce` |
| `subtract` | const | `out-of-scope` | `a.sub(b)` | Library method |
| `multiply` | const | `out-of-scope` | `a.mul(b)` | Library method |
| `multiplyAll` | const | `out-of-scope` | `xs.reduce((acc, x) => acc.mul(x), new Fraction(1))` | `reduce` |
| `divide` | const | `out-of-scope` | `b.equals(0) ? undefined : a.div(b)` | Zero divisor is visible at the call |
| `divideUnsafe` | const | `out-of-scope` | `a.div(b)` | Throws on zero |
| `pow` | const | `out-of-scope` | `a.pow(n)` (integer `n`) | `0` to a negative power throws in the library |
| `powUnsafe` | const | `out-of-scope` | `a.pow(n)` | Same |
| `nthRoot` | const | `out-of-scope` | `a.pow(new Fraction(1, n))`, which the library returns only when the result is rational (else `null`) | Exact roots only |
| `nthRootUnsafe` | const | `out-of-scope` | `const r = a.pow(new Fraction(1, n)); if (r === null) throw new RangeError('no exact root');` | Defect when not exact |
| `negate` | const | `out-of-scope` | `a.neg()` | Library method |
| `abs` | const | `out-of-scope` | `a.abs()` | Library method |
| `sign` | const | `out-of-scope` | `a.compare(0)` (-1, 0 or 1) | Or the sign of `num` in the hand-written form |
| `Order` | const | `out-of-scope` | `(a: Fraction, b: Fraction) => a.compare(b)` | A comparator for `toSorted` |
| `Equivalence` | const | `out-of-scope` | `(a: Fraction, b: Fraction) => a.equals(b)` | Reduced fractions compare field by field |
| `equals` | const | `out-of-scope` | `a.equals(b)` | Library method |
| `isLessThan` | const | `out-of-scope` | `a.lt(b)` / `a.num * b.den < b.num * a.den` | Cross-multiply; no division |
| `isLessThanOrEqualTo` | const | `out-of-scope` | `a.lte(b)` | Library method |
| `isGreaterThan` | const | `out-of-scope` | `a.gt(b)` | Library method |
| `isGreaterThanOrEqualTo` | const | `out-of-scope` | `a.gte(b)` | Library method |
| `between` | const | `out-of-scope` | `x.gte(lo) && x.lte(hi)` | Expression |
| `clamp` | const | `out-of-scope` | `x.lt(lo) ? lo : x.gt(hi) ? hi : x` | Conditional |
| `min` | const | `out-of-scope` | `a.lte(b) ? a : b` | Conditional |
| `max` | const | `out-of-scope` | `a.gte(b) ? a : b` | Conditional |
| `isZero` | const | `out-of-scope` | `a.equals(0)` / `q.num === 0n` | Expression |
| `isNegative` | const | `out-of-scope` | `a.compare(0) < 0` / `q.num < 0n` | Expression |
| `isPositive` | const | `out-of-scope` | `a.compare(0) > 0` / `q.num > 0n` | Expression |
| `isInteger` | const | `out-of-scope` | `a.d === 1n` / `q.den === 1n` | Denominator of a reduced fraction |
| `format` | const | `out-of-scope` | `a.toFraction()` / `q.num + '/' + q.den` | Text form `n/d` |
| `toNumberUnsafe` | const | `out-of-scope` | `a.valueOf()` / `Number(q.num) / Number(q.den)` | Lossy by nature |
| `toBigDecimal` | const | `out-of-scope` | `new Decimal(q.num.toString()).div(q.den.toString())` with the decimal library of your choice | Needs a precision; see BigDecimal (batch C08) |

## You already have this

Exact fractions, bundled with your error handling in case a retry ever needs to be performed three-sevenths of a time.

**Not ours to ship; use this** (`out-of-scope`, 42)

- `Rational.Rational` → `Fraction` from the library, or `type Q = { num: bigint; den: bigint }`
- `Rational.isRational` → `x instanceof Fraction`
- `Rational.make` → `d === 0n ? undefined : new Fraction(n, d)`
- `Rational.makeUnsafe` → `new Fraction(n, d)`
- `Rational.fromBigInt` → `new Fraction(n)` / `{ num: n, den: 1n }`
- `Rational.fromBigDecimal` → `new Fraction(decimal.toString())`
- `Rational.fromNumber` → `Number.isFinite(x) ? new Fraction(x) : undefined`
- `Rational.fromNumberUnsafe` → `new Fraction(x)`
- `Rational.fromString` → `try { return new Fraction('3/4'); } catch { return undefined; }`
- `Rational.fromStringUnsafe` → `new Fraction('3/4')`
- `Rational.sum` → `a.add(b)`
- `Rational.sumAll` → `xs.reduce((acc, x) => acc.add(x), new Fraction(0))`
- `Rational.subtract` → `a.sub(b)`
- `Rational.multiply` → `a.mul(b)`
- `Rational.multiplyAll` → `xs.reduce((acc, x) => acc.mul(x), new Fraction(1))`
- `Rational.divide` → `b.equals(0) ? undefined : a.div(b)`
- `Rational.divideUnsafe` → `a.div(b)`
- `Rational.pow` → `a.pow(n)` (integer `n`)
- `Rational.powUnsafe` → `a.pow(n)`
- `Rational.nthRoot` → `a.pow(new Fraction(1, n))`, which the library returns only when the result is rational (else `null`)
- `Rational.nthRootUnsafe` → `const r = a.pow(new Fraction(1, n)); if (r === null) throw new RangeError('no exact root');`
- `Rational.negate` → `a.neg()`
- `Rational.abs` → `a.abs()`
- `Rational.sign` → `a.compare(0)` (-1, 0 or 1)
- `Rational.Order` → `(a: Fraction, b: Fraction) => a.compare(b)`
- `Rational.Equivalence` → `(a: Fraction, b: Fraction) => a.equals(b)`
- `Rational.equals` → `a.equals(b)`
- `Rational.isLessThan` → `a.lt(b)` / `a.num * b.den < b.num * a.den`
- `Rational.isLessThanOrEqualTo` → `a.lte(b)`
- `Rational.isGreaterThan` → `a.gt(b)`
- `Rational.isGreaterThanOrEqualTo` → `a.gte(b)`
- `Rational.between` → `x.gte(lo) && x.lte(hi)`
- `Rational.clamp` → `x.lt(lo) ? lo : x.gt(hi) ? hi : x`
- `Rational.min` → `a.lte(b) ? a : b`
- `Rational.max` → `a.gte(b) ? a : b`
- `Rational.isZero` → `a.equals(0)` / `q.num === 0n`
- `Rational.isNegative` → `a.compare(0) < 0` / `q.num < 0n`
- `Rational.isPositive` → `a.compare(0) > 0` / `q.num > 0n`
- `Rational.isInteger` → `a.d === 1n` / `q.den === 1n`
- `Rational.format` → `a.toFraction()` / `q.num + '/' + q.den`
- `Rational.toNumberUnsafe` → `a.valueOf()` / `Number(q.num) / Number(q.den)`
- `Rational.toBigDecimal` → `new Decimal(q.num.toString()).div(q.den.toString())` with the decimal library of your choice

## Use these instead

Arbitrary-precision fractions are a fine thing to need and an odd thing to get from an effect system.

- Nothing to install: `bigint` for the numerator and denominator; integer minor units cover most money and ratio code without any fraction type
- A reduced `{ num: bigint; den: bigint }` pair with a positive `den`, in your own `src/migrated/rational.ts`: the default of the migration, which adds no package for fractions. Fits because: exact, and only the functions that you use
- [mathjs](https://www.npmjs.com/package/mathjs): full maths toolkit with `fraction`, `bignumber` and expression parsing. Fits because: when fractions are one part of a larger numeric problem; plain synchronous functions; Apache-2.0

## Notes and gaps

- Same answer as BigDecimal in batch C08: numeric tower types are application or library territory (RC-3). No `@better-effect/*` API takes or returns a rational.
- The table uses `Fraction` from a rational library as the stand-in ("lib"). Where the operation is short enough to write by hand, the hand-written `{ num, den }` form is shown instead. Hand-written sketch (example only): `type Q = { num: bigint; den: bigint }; const gcd = (a: bigint, b: bigint): bigint => (b === 0n ? (a < 0n ? -a : a) : gcd(b, a % b)); const q = (n: bigint, d: bigint): Q => { const g = gcd(n, d) * (d < 0n ? -1n : 1n); return { num: n / g, den: d / g }; };`
- Operations that can be undefined (zero denominator, inexact root, non-finite input) return an Option upstream. A library throws or returns `NaN`-like values; decide per call site whether that is a defect (throw) or an expected case (`if (d === 0n) return fail(new DivisionByZero())`).
- Comparison never needs division: `a.num * b.den < b.num * a.den` when both denominators are positive.

---
<!-- file: api/packages/effect/RcMap.md -->

# packages/effect/RcMap → better-effect

Upstream purpose: A scoped, reference-counted map of resources: `get(key)` acquires the resource through a lookup function on first use, shares it between concurrent users of the same key, releases it when the last user's scope closes (optionally after an idle time-to-live) and supports capacity limits, invalidation and keep-alive touches.

Module disposition: new-in-be → `@better-effect/wire` `keyed((key) => resource, { idleTtl, capacity })` (proposal N-C09-04, reused)

Package fate: see package summary

## Exports (10)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `RcMap` | interface | `new-in-be` | `@better-effect/wire` `Keyed<K, A>` returned by `keyed(…)` | N-C09-04 |
| `State` | type | `not-needed` | Nothing to write; `Keyed` internals are not exported | Upstream exports its internal open/closed state |
| `State` | namespace | `not-needed` | Nothing to write; `Keyed` internals are not exported | Same |
| `make` | const | `new-in-be` | `const conns = keyed((tenantId: string) => openTenantDb(tenantId), { idleTtl: 60_000, capacity: 100 })` | N-C09-04; `idleTtl` may be a function of the key |
| `get` | const | `new-in-be` | `await using lease = scope(); const conn = await use(lease.adopt(conns.get(tenantId))); conn.query(…)` | N-C09-04; the `using` block is the scope that holds the reference |
| `getOption` | const | `new-in-be` | `await using lease = conns.peek(tenantId); if (lease === undefined) return …` | N-C10-03; leases an existing entry, never builds |
| `keys` | const | `new-in-be` | `conns.keys()` | N-C10-03; iterator over current keys |
| `invalidate` | const | `new-in-be` | `conns.invalidate(tenantId)` | N-C09-04; disposed after the last lease returns |
| `has` | const | `new-in-be` | `conns.has(tenantId)` | N-C10-03 |
| `touch` | const | `new-in-be` | `conns.touch(tenantId)` | N-C10-03; restarts the idle timer |

## You already have this

A `Map` that counts who is looking. That part is worth having.

**The concept is gone; write this instead** (`not-needed`, 2)

- `RcMap.State` → Nothing to write; `Keyed` internals are not exported
- `RcMap.State` → Nothing to write; `Keyed` internals are not exported

## Notes and gaps

- Reuses proposal N-C09-04 from batch C09 (LayerMap): `const conns = keyed((tenantId: string) => openTenantDb(tenantId), { idleTtl: 60_000, capacity: 100 })`; `await using lease = await conns.get(tenantId, signal)`; disposal of the lease decrements the count; an entry with no leases is disposed after `idleTtl`; in-flight builds for one key are shared; a failed build is not cached.
- Refinement of N-C09-04 needed for this module (recorded as N-C10-03): (1) the factory may return any value or `AsyncDisposable`, not only a `wire` result, and the lease exposes it under a neutral name. N-C09-04 wrote `lease.deps` and this file wrote `lease.value`; DL-110 (1 Dec) chose neither: the lease hands back the resource itself (`lease.adopt(…)`). (2) Inspection and control beyond `get` and `invalidate`: `conns.has(key)`, `conns.keys()`, `conns.peek(key)` (lease an existing entry without building) and `conns.touch(key)` (restart the idle timer). Rationale: upstream exposes all four, and connection-per-tenant code uses `touch` for keep-alive and `peek` for "use it only if already open".
- Capacity: upstream fails `get` with a capacity error when the map is full. Under N-C09-04 the behaviour at capacity was not specified. Proposed: `get` fails with a typed `KeyedAtCapacity` error in `E` (expected, `recover`-able), because silently evicting a leased resource would break the lease.
- Typed lookup failure (`E` on the upstream type) follows Q-C09-04 (can factories fail with typed errors). Rows show the lease form, which is the same under either answer.
- `keyed` sits in `@better-effect/wire` because that is where N-C09-04 put it. With the refinement above it is a general resource primitive; whether it should live in `@better-effect/sync` or `@better-effect/cache` instead is worth one line in the N-C09-04 discussion.

---
<!-- file: api/packages/effect/RcRef.md -->

# packages/effect/RcRef → better-effect

Upstream purpose: A reference-counted handle to a single lazily acquired resource: the first `get` acquires it, concurrent users share it, it is released when the last user's scope closes (optionally after an idle time-to-live), and it can be invalidated so the next `get` acquires a fresh one.

Module disposition: new-in-be → `@better-effect/wire` `lazy()` handle with `lease()` / `invalidate()` / `refresh()` (proposal N-C09-05, reused)

Package fate: see package summary

## Exports (5)

| Export | Kind | Disposition | better-effect equivalent | Note |
|---|---|---|---|---|
| `RcRef` | interface | `new-in-be` | The handle returned by `lazy(factory, { idleTtl })` in `@better-effect/wire` | N-C09-05, with the `idleTtl` refinement N-C10-04 |
| `RcRef` | namespace | `not-needed` | Nothing to write; `Awaited<ReturnType<typeof getDb>>` gives the value type | Variance helpers |
| `make` | const | `new-in-be` | `const getDb = lazy(() => openDb(url), { idleTtl: 30_000 })` | N-C09-05 + N-C10-04; acquire on first use, dispose when idle |
| `get` | const | `new-in-be` | `await using lease = scope(); const db = await use(lease.adopt(getDb.lease)); db.query(…)` | N-C09-05; plain `await getDb()` when the value never needs to be released |
| `invalidate` | const | `new-in-be` | `getDb.invalidate()` | N-C09-05; next call rebuilds, old value disposed after its users finish |

## You already have this

`RcMap` for people with exactly one key.

**The concept is gone; write this instead** (`not-needed`, 1)

- `RcRef.RcRef` → Nothing to write; `Awaited<ReturnType<typeof getDb>>` gives the value type

## Notes and gaps

- Reuses proposal N-C09-05 from batch C09 (LayerRef): `lazy` returns a callable handle; `await getDb()` builds once and shares; `getDb.invalidate()` makes the next call rebuild and disposes the old value when its in-flight users finish; `await using lease = await getDb.lease()` holds the value across an invalidate or refresh.
- One behavioural difference to settle (recorded as N-C10-04, a refinement of N-C09-05): upstream releases the resource when the reference count drops to zero (after an optional idle time), and re-acquires on the next `get`. `lazy()` as described in RT-04 keeps the value for the life of the warm container. Proposed: an `idleTtl` option, `lazy(factory, { idleTtl: 30_000 })`: when set, the value is disposed once no lease has been held for that long; when omitted, behaviour stays as in RT-04. Rationale: an expensive, rarely used client (a browser instance, a reporting connection) should not stay open forever, and the lease counting needed for this already exists in N-C09-05.
- Without `idleTtl`, exact upstream semantics are available today through the keyed proposal with a constant key: `keyed(() => openDb(), { idleTtl })` and `get('db')`. The refinement removes that workaround.
- Typed acquire failure follows Q-C09-04.

> Synced from Google Drive (master) at H12, 2026-12-01; do not edit here — edit on Drive. (Placed at the end, not the top: lint mapping provenance tests refer to line numbers of these files.)
