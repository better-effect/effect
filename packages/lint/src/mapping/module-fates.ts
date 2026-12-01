import type { ModuleFate } from '../mapping.ts';

/** Fate of every upstream module of conversion bundles C08 to C12 (149 modules). */
export const MODULE_FATES_TABLE: readonly ModuleFate[] = [
  {
    module: 'Arbitrary',
    disposition: 'out-of-scope',
    target:
      'a property-based testing library used directly from the test runner; property bodies call `run(op, fakeDeps)` from `@better-effect/core` / `@better-effect/test`',
    anchor: 'not-yet-covered',
    source: 'C08:9',
  },
  {
    module: 'Array',
    disposition: 'platform',
    target:
      'native `Array.prototype` methods (ES2023 copying methods, ES2025 iterator helpers and Set methods), `Object.groupBy`, spread and destructuring',
    anchor: 'not-yet-covered',
    source: 'C08:100',
  },
  {
    module: 'BigDecimal',
    disposition: 'out-of-scope',
    target:
      'an arbitrary-precision decimal library chosen by the application, or integer minor units in `bigint`; better-effect ships no numeric types',
    anchor: 'not-yet-covered',
    source: 'C08:393',
  },
  {
    module: 'BigInt',
    disposition: 'platform',
    target:
      'native `bigint` operators and `BigInt()`; a few number-theory helpers are left to a math utility library',
    anchor: 'not-yet-covered',
    source: 'C08:507',
  },
  {
    module: 'Boolean',
    disposition: 'platform',
    target: 'native boolean operators (`!`, `&&`, `||`, `!==`) and `if`',
    anchor: 'not-yet-covered',
    source: 'C08:604',
  },
  {
    module: 'Brand',
    disposition: 'standard',
    target:
      'the brand feature of the Standard Schema validator used through `@better-effect/schema` (`decode(schema)` yields the branded type); a pure type-level brand is…',
    anchor: 'not-yet-covered',
    source: 'C08:660',
  },
  {
    module: 'ByteSize',
    disposition: 'not-needed',
    target:
      'a plain `number` (or `bigint`) of bytes; `Intl.NumberFormat` unit formatting for display',
    anchor: 'not-yet-covered',
    source: 'C08:712',
  },
  {
    module: 'Bytes',
    disposition: 'platform',
    target: '`Uint8Array` / `Blob` APIs and a short loop',
    anchor: 'not-yet-covered',
    source: 'C08:832',
  },
  {
    module: 'Cache',
    disposition: 'package',
    target: '`@better-effect/cache` `memo(op, { key, ttl(result), shareInFlight, capacity })`',
    anchor: 'cache-memo',
    source: 'C08:859',
  },
  {
    module: 'Cause',
    disposition: 'not-needed',
    target:
      'no cause tree (DL-07, CC-01); typed failures are `Result` errors, defects are native throws, interruption is an `AbortSignal` reason, and `settle` in `@better-…',
    anchor: 'error-handling',
    source: 'C08:899',
  },
  {
    module: 'Channel',
    disposition: 'not-needed',
    target:
      'no channel abstraction; sources are `AsyncIterable<T>` / `ReadableStream<T>`, transforms are async generators or `TransformStream`, sinks are `WritableStream`…',
    anchor: 'not-yet-covered',
    source: 'C08:1029',
  },
  {
    module: 'ChannelSchema',
    disposition: 'package',
    target:
      '`@better-effect/stream` `mapOp` (name proposed, N-C08-05) combined with `@better-effect/schema` `decode(schema)`',
    anchor: 'not-yet-covered',
    source: 'C08:1278',
  },
  {
    module: 'Chunk',
    disposition: 'not-needed',
    target:
      'plain `readonly T[]` with native array methods (no implicit chunking in `@better-effect/stream`)',
    anchor: 'not-yet-covered',
    source: 'C08:1305',
  },
  {
    module: 'Clock',
    disposition: 'core',
    target:
      'ambient `now()` / `sleep()` on the op context, overridable per `run` and with `@better-effect/test` `fakeClock` (DL-08, CC-04, B-03)',
    anchor: 'time',
    source: 'C08:1495',
  },
  {
    module: 'Codegen',
    disposition: 'tooling',
    target:
      'not shipped as a library; `@better-effect/codemod` uses a TypeScript AST/printer library internally, and application-level generators (OpenAPI, SQL, protobuf c…',
    anchor: 'not-yet-covered',
    source: 'C08:1526',
  },
  {
    module: 'Combiner',
    disposition: 'not-needed',
    target: 'a plain binary function `(a: A, b: A) => A` passed to `reduce`',
    anchor: 'not-yet-covered',
    source: 'C08:1587',
  },
  {
    module: 'Config',
    disposition: 'package',
    target:
      '`@better-effect/config` `config(schema, source)` returning `Op<Config, ConfigError>`; value shapes come from the Standard Schema validator',
    anchor: 'not-yet-covered',
    source: 'C08:1635',
  },
  {
    module: 'ConfigProvider',
    disposition: 'package',
    target:
      'the `source` argument of `@better-effect/config` `config(schema, source)`: a plain object (for example `process.env`) or a small source function',
    anchor: 'not-yet-covered',
    source: 'C08:1727',
  },
  {
    module: 'Console',
    disposition: 'platform',
    target:
      'the global `console` (WHATWG Console Standard), or an injected logger port in `deps` when output must be captured',
    anchor: 'not-yet-covered',
    source: 'C08:1783',
  },
  {
    module: 'Context',
    disposition: 'not-needed',
    target:
      'a plain deps object type declared per op (`{ db: Db; log: Log }`), built once by `@better-effect/wire` `wire()` and narrowed with `provide` from `@better-effec…',
    anchor: 'services-wire',
    source: 'C08:1848',
  },
  {
    module: 'Cron',
    disposition: 'out-of-scope',
    target:
      'a cron-expression library for parsing and next-run computation; the platform scheduler (EventBridge Scheduler, Workers Cron Triggers, Kubernetes CronJob) for a…',
    anchor: 'not-yet-covered',
    source: 'C08:1931',
  },
  {
    module: 'Data',
    disposition: 'core',
    target:
      "`NamedError('X')<{…}>` for errors; everything else is plain TypeScript (classes, `readonly` object types, discriminated unions)",
    anchor: 'tagged-errors',
    source: 'C08:1988',
  },
  {
    module: 'DateTime',
    disposition: 'platform',
    target:
      '`Temporal.Instant` / `Temporal.ZonedDateTime` / `Temporal.PlainDate` and `Intl.DateTimeFormat`; the current time comes from the ambient `now()` of `@better-eff…',
    anchor: 'not-yet-covered',
    source: 'C08:2025',
  },
  {
    module: 'Deferred',
    disposition: 'package',
    target:
      '`@better-effect/sync` `deferred` (thin, signal-aware layer over `Promise.withResolvers`)',
    anchor: 'not-yet-covered',
    source: 'C08:2221',
  },
  {
    module: 'Differ',
    disposition: 'not-needed',
    target:
      'no fiber-local state to fork and merge (DL-01); application-level diffing uses a JSON diff/patch library',
    anchor: 'not-yet-covered',
    source: 'C08:2286',
  },
  {
    module: 'Duration',
    disposition: 'platform',
    target:
      'plain milliseconds (`number`) in every better-effect API; `Temporal.Duration` for ISO-8601 and calendar-aware durations; `Intl.DurationFormat` for display',
    anchor: 'time',
    source: 'C08:2317',
  },
  {
    module: 'Effect',
    disposition: 'core',
    target:
      '`@better-effect/core`: `Op`, `op`, `use`, `fail`, `recover`, `mapError`, `map`, `tap`, `orElse`, `provide`, `scope`/`spawn`, `all`, `race`, `timeout`, `settle`…',
    anchor: 'generators',
    source: 'C08:2460',
  },
  {
    module: 'Effectable',
    disposition: 'not-needed',
    target:
      'an `Op` is a function; anything that wants to "be an op" exposes one as a property or is one',
    anchor: 'not-yet-covered',
    source: 'C08:2828',
  },
  {
    module: 'Equal',
    disposition: 'not-needed',
    target:
      "`===` / `Object.is` for identity, explicit key functions where better-effect compares (`memo`'s `key`), and a deep-equal function from the test runner or a uti…",
    anchor: 'not-yet-covered',
    source: 'C08:2861',
  },
  {
    module: 'Equivalence',
    disposition: 'not-needed',
    target: 'a plain function `(a: T, b: T) => boolean`',
    anchor: 'not-yet-covered',
    source: 'C08:2909',
  },
  {
    module: 'ErrorReporter',
    disposition: 'not-needed',
    target:
      "no reporter registry; defects reach the platform's own handlers, failures are recorded on spans by `@better-effect/otel`",
    anchor: 'not-yet-covered',
    source: 'C09:11',
  },
  {
    module: 'ExecutionPlan',
    disposition: 'new-in-be',
    target: '`@better-effect/schedule` `fallback(makeOp, steps)` (proposal N-C09-01)',
    anchor: 'not-yet-covered',
    source: 'C09:70',
  },
  {
    module: 'Exit',
    disposition: 'not-needed',
    target:
      '`Result<A, E>` from `run`, and the four-way outcome of `settle` in `@better-effect/core`',
    anchor: 'running',
    source: 'C09:123',
  },
  {
    module: 'Fiber',
    disposition: 'not-needed',
    target: '`scope` / `spawn` in `@better-effect/core` (no fibers: DL-01)',
    anchor: 'concurrency',
    source: 'C09:213',
  },
  {
    module: 'FiberHandle',
    disposition: 'new-in-be',
    target: '`@better-effect/sync` `taskSlot(s)` (proposal N-C09-02)',
    anchor: 'not-yet-covered',
    source: 'C09:267',
  },
  {
    module: 'FiberMap',
    disposition: 'new-in-be',
    target: '`@better-effect/sync` `taskMap(s)` (proposal N-C09-02)',
    anchor: 'not-yet-covered',
    source: 'C09:319',
  },
  {
    module: 'FiberSet',
    disposition: 'core',
    target: '`scope(async (s) => { s.spawn(op) })` in `@better-effect/core`',
    anchor: 'not-yet-covered',
    source: 'C09:375',
  },
  {
    module: 'FileSystem',
    disposition: 'platform',
    target:
      '`node:fs/promises` (Node, Bun, Deno) lifted with an inline `airlock`; a narrow port type in your deps where tests need a fake',
    anchor: 'not-yet-covered',
    source: 'C09:429',
  },
  {
    module: 'Filter',
    disposition: 'not-needed',
    target: 'TypeScript type guards, `x.name` checks and `recover` in `@better-effect/core`',
    anchor: 'not-yet-covered',
    source: 'C09:503',
  },
  {
    module: 'Formatter',
    disposition: 'platform',
    target: '`util.inspect`, `JSON.stringify`, `String()`, `Date.prototype.toISOString`',
    anchor: 'not-yet-covered',
    source: 'C09:601',
  },
  {
    module: 'Function',
    disposition: 'not-needed',
    target: 'plain function calls, arrow functions and TypeScript operators',
    anchor: 'imports',
    source: 'C09:643',
  },
  {
    module: 'Glob',
    disposition: 'platform',
    target:
      '`path.matchesGlob` and `fs.glob` in Node; a glob-matching library where the runtime has none',
    anchor: 'not-yet-covered',
    source: 'C09:732',
  },
  {
    module: 'Graph',
    disposition: 'out-of-scope',
    target:
      'a general-purpose graph library chosen by the application; `Map`-based adjacency for small cases',
    anchor: 'not-yet-covered',
    source: 'C09:775',
  },
  {
    module: 'HKT',
    disposition: 'not-needed',
    target: 'no HKT encoding (design stance; CC-09 limits conditional-type depth to 2)',
    anchor: 'not-yet-covered',
    source: 'C09:1085',
  },
  {
    module: 'Hash',
    disposition: 'not-needed',
    target: 'no structural hashing; `Map`/`Set` with primitive keys or a key function',
    anchor: 'not-yet-covered',
    source: 'C09:1126',
  },
  {
    module: 'HashMap',
    disposition: 'platform',
    target:
      '`Map` (copy with `new Map(m)` when an update must not be shared), iterator helpers on `entries()`',
    anchor: 'not-yet-covered',
    source: 'C09:1189',
  },
  {
    module: 'HashRing',
    disposition: 'out-of-scope',
    target: 'cluster sharding belongs to the platform or a consistent-hashing library (DL-05)',
    anchor: 'not-yet-covered',
    source: 'C09:1309',
  },
  {
    module: 'HashSet',
    disposition: 'platform',
    target:
      '`Set` with the ES2025 set methods (`union`, `intersection`, `difference`, `isSubsetOf`) and iterator helpers',
    anchor: 'not-yet-covered',
    source: 'C09:1363',
  },
  {
    module: 'IgnoreFile',
    disposition: 'out-of-scope',
    target: 'an ignore-file parsing library chosen by the application',
    anchor: 'not-yet-covered',
    source: 'C09:1436',
  },
  {
    module: 'Inspectable',
    disposition: 'platform',
    target:
      "`toJSON()`, `toString()` and `Symbol.for('nodejs.util.inspect.custom')` implemented directly where wanted",
    anchor: 'not-yet-covered',
    source: 'C09:1477',
  },
  {
    module: 'Iterable',
    disposition: 'platform',
    target:
      'ES2025 iterator helpers (`Iterator.from(x).map/filter/take/drop/flatMap/some/every/find/reduce/forEach/toArray`), `Iterator.concat`, and short generator functi…',
    anchor: 'not-yet-covered',
    source: 'C09:1528',
  },
  {
    module: 'JsonPatch',
    disposition: 'standard',
    target: 'RFC 6902 JSON Patch through a JSON Patch library chosen by the application',
    anchor: 'not-yet-covered',
    source: 'C09:1665',
  },
  {
    module: 'JsonPointer',
    disposition: 'standard',
    target:
      "RFC 6901 JSON Pointer; two `replaceAll` calls or the JSON Patch / JSON Schema library's pointer helper",
    anchor: 'not-yet-covered',
    source: 'C09:1708',
  },
  {
    module: 'JsonSchema',
    disposition: 'standard',
    target:
      'JSON Schema Draft 2020-12 emitted by the Standard Schema validator; dialect conversion is out of scope',
    anchor: 'not-yet-covered',
    source: 'C09:1755',
  },
  {
    module: 'Latch',
    disposition: 'new-in-be',
    target: '`@better-effect/sync` `gate({ open })` (proposal N-C09-03)',
    anchor: 'not-yet-covered',
    source: 'C09:1841',
  },
  {
    module: 'Layer',
    disposition: 'package',
    target:
      '`@better-effect/wire` `wire({ name: (deps) => service, … })` plus `lazy()`; fakes via `@better-effect/test`',
    anchor: 'services-wire',
    source: 'C09:1884',
  },
  {
    module: 'LayerMap',
    disposition: 'new-in-be',
    target:
      '`@better-effect/wire` `keyed((key) => wire({…}), { idleTtl, capacity })` (proposal N-C09-04)',
    anchor: 'not-yet-covered',
    source: 'C09:2009',
  },
  {
    module: 'LayerRef',
    disposition: 'new-in-be',
    target:
      '`@better-effect/wire` `lazy()` handle with `refresh()` and `invalidate()` (proposal N-C09-05)',
    anchor: 'not-yet-covered',
    source: 'C09:2049',
  },
  {
    module: 'Logger',
    disposition: 'standard',
    target:
      "no own logger: the application's logger as a declared dep, or OpenTelemetry Logs (CC-07)",
    anchor: 'logging',
    source: 'C09:2085',
  },
  {
    module: 'index',
    disposition: 'not-needed',
    target:
      'no namespace barrel; each `@better-effect/*` package exposes per-function entry points (C-06)',
    anchor: 'not-yet-covered',
    source: 'C09:2182',
  },
  {
    module: 'LogLevel',
    disposition: 'standard',
    target:
      "OpenTelemetry `SeverityNumber` (Logs data model), or the level names of the application's logger",
    anchor: 'not-yet-covered',
    source: 'C10:11',
  },
  {
    module: 'ManagedRuntime',
    disposition: 'package',
    target:
      '`@better-effect/wire` `lazy(() => wire({…}))` plus `run(op, await getDeps())` (B-05, RT-04)',
    anchor: 'runtime-lazy',
    source: 'C10:76',
  },
  {
    module: 'Match',
    disposition: 'platform',
    target:
      '`switch` on the discriminant with a `satisfies never` default (TypeScript narrowing); `recover` in `@better-effect/core` for tagged errors',
    anchor: 'not-yet-covered',
    source: 'C10:115',
  },
  {
    module: 'Metric',
    disposition: 'standard',
    target:
      'OpenTelemetry Metrics API (`metrics.getMeter(name).createCounter(…)` and friends) called directly (CC-07, ST-16)',
    anchor: 'not-yet-covered',
    source: 'C10:256',
  },
  {
    module: 'MutableHashMap',
    disposition: 'platform',
    target: '`Map`',
    anchor: 'not-yet-covered',
    source: 'C10:395',
  },
  {
    module: 'MutableHashSet',
    disposition: 'platform',
    target: '`Set`',
    anchor: 'not-yet-covered',
    source: 'C10:464',
  },
  {
    module: 'MutableList',
    disposition: 'platform',
    target:
      'a plain array used as a queue (`push`, `shift`, `splice`), or `@better-effect/sync` `channel` when consumers must wait',
    anchor: 'not-yet-covered',
    source: 'C10:517',
  },
  {
    module: 'MutableRef',
    disposition: 'platform',
    target: 'a `let` variable, or a `{ current: T }` object when the cell must be shared',
    anchor: 'not-yet-covered',
    source: 'C10:596',
  },
  {
    module: 'Newtype',
    disposition: 'platform',
    target:
      "a TypeScript branded intersection type: `type UserId = string & { readonly __brand: 'UserId' }`",
    anchor: 'not-yet-covered',
    source: 'C10:664',
  },
  {
    module: 'NonEmptyIterable',
    disposition: 'platform',
    target: 'the tuple type `readonly [T, ...T[]]` and destructuring',
    anchor: 'not-yet-covered',
    source: 'C10:720',
  },
  {
    module: 'Number',
    disposition: 'platform',
    target: 'arithmetic operators, `Math`, `Number`',
    anchor: 'not-yet-covered',
    source: 'C10:763',
  },
  {
    module: 'Optic',
    disposition: 'not-needed',
    target:
      'object and array spread for shallow updates, `structuredClone` plus assignment or an immutable-update library for deep ones',
    anchor: 'not-yet-covered',
    source: 'C10:859',
  },
  {
    module: 'Option',
    disposition: 'platform',
    target: '`T | undefined` with `??`, `?.`, `if (x !== undefined)` and control-flow narrowing',
    anchor: 'not-yet-covered',
    source: 'C10:951',
  },
  {
    module: 'Order',
    disposition: 'platform',
    target:
      'a comparator function `(a: T, b: T) => number` passed to `toSorted`; `Intl.Collator` for text',
    anchor: 'not-yet-covered',
    source: 'C10:1128',
  },
  {
    module: 'Ordering',
    disposition: 'platform',
    target:
      'the number returned by a comparator (`negative | 0 | positive`), as `Array.prototype.sort` defines it',
    anchor: 'not-yet-covered',
    source: 'C10:1218',
  },
  {
    module: 'PartitionedSemaphore',
    disposition: 'new-in-be',
    target:
      '`@better-effect/sync` `semaphore(n)` with a `partition` option on `acquire` (proposal N-C10-01)',
    anchor: 'not-yet-covered',
    source: 'C10:1260',
  },
  {
    module: 'Path',
    disposition: 'platform',
    target:
      '`node:path` (available on Node, Bun, Deno and Cloudflare Workers with Node compatibility), `node:url` for file URLs, `URL` for web paths',
    anchor: 'not-yet-covered',
    source: 'C10:1307',
  },
  {
    module: 'PathFilter',
    disposition: 'out-of-scope',
    target:
      'a gitignore-rule library or a glob matcher chosen by the application (same answer as IgnoreFile and Glob in batch C09)',
    anchor: 'not-yet-covered',
    source: 'C10:1359',
  },
  {
    module: 'Pipeable',
    disposition: 'not-needed',
    target:
      'call the function: `recover(timeout(op, 500), handlers)`; there is no `v.pipe()` (CC-08)',
    anchor: 'not-yet-covered',
    source: 'C10:1435',
  },
  {
    module: 'PlatformError',
    disposition: 'core',
    target:
      "application-defined `NamedError` errors created in the `classify` option of `airlock`, from the native error's `code` (linked to Q-C09-03)",
    anchor: 'not-yet-covered',
    source: 'C10:1482',
  },
  {
    module: 'Pool',
    disposition: 'open',
    target:
      "Q-C10-02: ship a `pool` in `@better-effect/sync`, or rely on the pools that client libraries already have (today's answer: the client's own pool)",
    anchor: 'not-yet-covered',
    source: 'C10:1524',
  },
  {
    module: 'Predicate',
    disposition: 'platform',
    target:
      'TypeScript type-guard functions `(x: unknown): x is T`, `typeof`, `instanceof`, `Array.isArray`, `in`, and the boolean operators',
    anchor: 'not-yet-covered',
    source: 'C10:1581',
  },
  {
    module: 'PrimaryKey',
    disposition: 'not-needed',
    target:
      'an explicit key function option where a key is needed (`memo(op, { key })`, `batch(loader)`), or an `id` field',
    anchor: 'not-yet-covered',
    source: 'C10:1730',
  },
  {
    module: 'PubSub',
    disposition: 'new-in-be',
    target:
      '`@better-effect/sync` `topic<T>({ capacity, overflow, replay })` with `publish` and `subscribe()` (proposal N-C10-02); `EventTarget` when no backpressure or as…',
    anchor: 'not-yet-covered',
    source: 'C10:1772',
  },
  {
    module: 'Pull',
    disposition: 'not-needed',
    target:
      'the iterator protocol: `await iterator.next()` returns `{ done, value }`; `for await` consumes it',
    anchor: 'not-yet-covered',
    source: 'C10:1857',
  },
  {
    module: 'Queue',
    disposition: 'package',
    target: '`@better-effect/sync` `channel<T>({ capacity, overflow })` (G1 parity table)',
    anchor: 'not-yet-covered',
    source: 'C10:1927',
  },
  {
    module: 'Random',
    disposition: 'platform',
    target:
      '`Math.random()` for non-security randomness, `crypto.getRandomValues` / `crypto.randomUUID` for anything security-relevant; seeding for tests is Q-C10-05',
    anchor: 'not-yet-covered',
    source: 'C10:2019',
  },
  {
    module: 'Rational',
    disposition: 'out-of-scope',
    target:
      'a rational-number library chosen by the application, or a `{ num: bigint; den: bigint }` pair with five small functions; better-effect ships no numeric types',
    anchor: 'not-yet-covered',
    source: 'C10:2074',
  },
  {
    module: 'RcMap',
    disposition: 'new-in-be',
    target:
      '`@better-effect/wire` `keyed((key) => resource, { idleTtl, capacity })` (proposal N-C09-04, reused)',
    anchor: 'not-yet-covered',
    source: 'C10:2196',
  },
  {
    module: 'RcRef',
    disposition: 'new-in-be',
    target:
      '`@better-effect/wire` `lazy()` handle with `lease()` / `invalidate()` / `refresh()` (proposal N-C09-05, reused)',
    anchor: 'not-yet-covered',
    source: 'C10:2239',
  },
  {
    module: 'Record',
    disposition: 'platform',
    target:
      '`Object.entries` / `Object.fromEntries` / `Object.keys` / `Object.hasOwn` / `Object.groupBy`, spread and rest destructuring (or a `Map` when keys are dynamic)',
    anchor: 'not-yet-covered',
    source: 'C11:11',
  },
  {
    module: 'Redactable',
    disposition: 'not-needed',
    target:
      "`toJSON()` (and Node's `util.inspect.custom`) on the class that holds the sensitive field, plus redaction paths in the logger; secrets themselves use the `reda…",
    anchor: 'not-yet-covered',
    source: 'C11:142',
  },
  {
    module: 'Redacted',
    disposition: 'new-in-be',
    target:
      '`@better-effect/config` `redacted(value)` / `reveal(secret)` / type `Redacted<T>` (proposal recorded in the page batches; reused here)',
    anchor: 'not-yet-covered',
    source: 'C11:195',
  },
  {
    module: 'Reducer',
    disposition: 'not-needed',
    target: '`Array.prototype.reduce(fn, initial)` with a plain function and a plain initial value',
    anchor: 'not-yet-covered',
    source: 'C11:238',
  },
  {
    module: 'Ref',
    disposition: 'platform',
    target:
      'a plain variable (`let`) or a `{ current: T }` holder; `semaphore(1)` from `@better-effect/sync` around updates that span an `await`',
    anchor: 'not-yet-covered',
    source: 'C11:282',
  },
  {
    module: 'References',
    disposition: 'not-needed',
    target:
      "no ambient reference system: logging settings live on the application's logger, tracing settings on the OpenTelemetry SDK and its context, run options on `run(…",
    anchor: 'not-yet-covered',
    source: 'C11:356',
  },
  {
    module: 'RegExp',
    disposition: 'platform',
    target: 'the global `RegExp`, `instanceof RegExp`, and `RegExp.escape` (ES2025)',
    anchor: 'not-yet-covered',
    source: 'C11:441',
  },
  {
    module: 'Request',
    disposition: 'package',
    target:
      "`@better-effect/cache` `batch(loader)`: the request is the key you pass to the batched function, completion is the loader's return value",
    anchor: 'not-yet-covered',
    source: 'C11:481',
  },
  {
    module: 'RequestResolver',
    disposition: 'package',
    target:
      '`@better-effect/cache` `batch(loader, options)`; caching by wrapping with `memo`; tracing with `traced`',
    anchor: 'not-yet-covered',
    source: 'C11:546',
  },
  {
    module: 'Resource',
    disposition: 'new-in-be',
    target:
      '`@better-effect/wire` `lazy()` handle with `refresh()` (proposal N-C09-05); automatic refresh via `repeat` from `@better-effect/schedule`',
    anchor: 'not-yet-covered',
    source: 'C11:604',
  },
  {
    module: 'Result',
    disposition: 'core',
    target:
      "`Result<A, E>`, `ok`, `err` in `@better-effect/core`; everything else is `if (r.kind === 'ok')` and ordinary expressions",
    anchor: 'not-yet-covered',
    source: 'C11:642',
  },
  {
    module: 'Runtime',
    disposition: 'new-in-be',
    target:
      'the process-main recipe (`airlocks/main.ts`) `runMain(op, deps, { exitCode? })` (proposal recorded in the page batches; reused here)',
    anchor: 'not-yet-covered',
    source: 'C11:769',
  },
  {
    module: 'Schedule',
    disposition: 'package',
    target:
      '`@better-effect/schedule`: `retry` / `repeat` options (`times`, `delay`, `policy`, `retryIf`, `retryOnError`) and policies as plain functions (`exponential`, `…',
    anchor: 'retry',
    source: 'C11:812',
  },
  {
    module: 'Scheduler',
    disposition: 'not-needed',
    target:
      'the JavaScript event loop (no own scheduler: DL-01, G2 3.1); the deterministic scheduler lives only in `@better-effect/test`',
    anchor: 'not-yet-covered',
    source: 'C11:911',
  },
  {
    module: 'Schema',
    disposition: 'standard',
    target:
      'any Standard Schema v1 validator, used through `@better-effect/schema` `decode(schema)` → `(input) => Op<A, ParseError>` (DL-03)',
    anchor: 'not-yet-covered',
    source: 'C11:966',
  },
  {
    module: 'SchemaAST',
    disposition: 'not-needed',
    target:
      'no own AST: the portable description of a schema is JSON Schema (`toJsonSchema(schema)` or the Standard JSON Schema interface); deeper introspection is the val…',
    anchor: 'not-yet-covered',
    source: 'C11:2401',
  },
  {
    module: 'SchemaGetter',
    disposition: 'not-needed',
    target:
      "a plain function passed to the validator's `v.transform(fn)` / `v.pipe(S, schema)`; most catalogue entries are one platform call",
    anchor: 'not-yet-covered',
    source: 'C11:2787',
  },
  {
    module: 'SchemaIssue',
    disposition: 'standard',
    target:
      'the flat Standard Schema `issues` array (`{ message, path }`), carried by `@better-effect/schema` `ParseError`',
    anchor: 'not-yet-covered',
    source: 'C11:2950',
  },
  {
    module: 'SchemaParser',
    disposition: 'package',
    target:
      '`@better-effect/schema` `decode(schema)` → `(input: unknown) => Op<A, ParseError>`; `run` from `@better-effect/core` choose the result style',
    anchor: 'not-yet-covered',
    source: 'C11:3066',
  },
  {
    module: 'SchemaRepresentation',
    disposition: 'not-needed',
    target:
      'JSON Schema as the one portable representation: emit with the validator (`toJsonSchema(schema)`) or the Standard JSON Schema interface; validate against receiv…',
    anchor: 'not-yet-covered',
    source: 'C11:3153',
  },
  {
    module: 'SchemaTransformation',
    disposition: 'not-needed',
    target:
      "the validator's `v.transform(fn)` / `v.pipe(S, schema)` for the decode direction, `recover` / `mapError` on the decode op for middleware; the encode half follo…",
    anchor: 'not-yet-covered',
    source: 'C11:3499',
  },
  {
    module: 'Scope',
    disposition: 'core',
    target:
      '`scope(async (s) => …)` and `resource(acquire, release)` in `@better-effect/core`, with `using` / `await using` and `AsyncDisposableStack` from the platform (C…',
    anchor: 'resources',
    source: 'C11:3640',
  },
  {
    module: 'ScopedCache',
    disposition: 'new-in-be',
    target:
      '`@better-effect/wire` `keyed((key) => wire({…}), { idleTtl, capacity })` with leases (proposal N-C09-04)',
    anchor: 'not-yet-covered',
    source: 'C11:3705',
  },
  {
    module: 'ScopedRef',
    disposition: 'new-in-be',
    target: '`@better-effect/wire` `lazy()` handle with `refresh()` (proposal N-C09-05)',
    anchor: 'not-yet-covered',
    source: 'C11:3758',
  },
  {
    module: 'SemVer',
    disposition: 'out-of-scope',
    target:
      'a semver library used directly (`semver.parse`, `semver.compare`, `semver.inc`); better-effect ships no version type',
    anchor: 'not-yet-covered',
    source: 'C11:3794',
  },
  {
    module: 'SemVerRange',
    disposition: 'out-of-scope',
    target:
      'a semver library used directly (`semver.satisfies`, `semver.maxSatisfying`, `new semver.Range(…)`)',
    anchor: 'not-yet-covered',
    source: 'C11:3927',
  },
  {
    module: 'Semaphore',
    disposition: 'package',
    target:
      '`@better-effect/sync` `semaphore(permits)`; permits are `Disposable`, released by `using`',
    anchor: 'not-yet-covered',
    source: 'C11:4005',
  },
  {
    module: 'Sink',
    disposition: 'package',
    target:
      '`@better-effect/stream` terminal operators `collect`, `forEach`, `drain` (each returns an `Op`), a `for await` loop for custom folds, and `WritableStream` / `p…',
    anchor: 'not-yet-covered',
    source: 'C11:4057',
  },
  {
    module: 'StandardSchema',
    disposition: 'standard',
    target:
      'the Standard Schema specification itself: `import type { StandardSchemaV1 } from "@standard-schema/spec"`; `@better-effect/schema` consumes it directly',
    anchor: 'not-yet-covered',
    source: 'C11:4235',
  },
  {
    module: 'Stdio',
    disposition: 'platform',
    target:
      '`process.argv`, `process.stdin` / `stdout` / `stderr` (as Web Streams via `Readable.toWeb` / `Writable.toWeb`), `isTTY`; a small I/O port in `deps` when it mus…',
    anchor: 'not-yet-covered',
    source: 'C11:4284',
  },
  {
    module: 'Stream',
    disposition: 'package',
    target:
      '`@better-effect/stream`: a small operator set over `AsyncIterable<T>` / `ReadableStream<T>` (`map`, `filter`, `tap`, `mapOp`, `scan`, `merge`, `switchMap`, `bu…',
    anchor: 'not-yet-covered',
    source: 'C12:11',
  },
  {
    module: 'String',
    disposition: 'platform',
    target:
      '`String.prototype` methods, template literals and the built-in `Capitalize` / `Uppercase` types; a case-conversion utility for the `fooCase` family',
    anchor: 'not-yet-covered',
    source: 'C12:459',
  },
  {
    module: 'Struct',
    disposition: 'platform',
    target:
      'object spread, rest destructuring, `Object.entries` / `Object.fromEntries`, and the built-in `Pick` / `Omit` types',
    anchor: 'not-yet-covered',
    source: 'C12:638',
  },
  {
    module: 'SubscriptionRef',
    disposition: 'open',
    target:
      'Q-C12-01: ship `@better-effect/sync` `observable<T>(initial)`, or document the three-line composition of a variable, `topic<T>({ replay: 1 })` (N-C10-02) and `…',
    anchor: 'not-yet-covered',
    source: 'C12:726',
  },
  {
    module: 'Supervisor',
    disposition: 'not-needed',
    target:
      'no fibers to supervise (DL-01); `scope` in `@better-effect/core` owns its children, and OpenTelemetry spans via `traced` are the lifecycle record',
    anchor: 'not-yet-covered',
    source: 'C12:800',
  },
  {
    module: 'Symbol',
    disposition: 'platform',
    target: '`typeof x === "symbol"`',
    anchor: 'not-yet-covered',
    source: 'C12:846',
  },
  {
    module: 'SynchronizedRef',
    disposition: 'package',
    target:
      'a `{ current: T }` holder guarded by `@better-effect/sync` `semaphore(1)` for updates that span an `await`',
    anchor: 'not-yet-covered',
    source: 'C12:875',
  },
  {
    module: 'Take',
    disposition: 'not-needed',
    target:
      '`IteratorResult<T>` from the iteration protocol; over a `@better-effect/sync` `channel`, closing the channel is the end marker',
    anchor: 'not-yet-covered',
    source: 'C12:944',
  },
  {
    module: 'Terminal',
    disposition: 'platform',
    target:
      '`node:readline/promises` and `process.stdin` / `process.stdout` (Node, Bun, Deno), behind a small port type in `deps` where tests need a fake; prompt UIs come…',
    anchor: 'not-yet-covered',
    source: 'C12:984',
  },
  {
    module: 'TextDiff',
    disposition: 'out-of-scope',
    target:
      'a text-diff library used directly (`diffLines`, `diffArrays`, `createTwoFilesPatch`, `applyPatch`); better-effect ships no diff algorithm',
    anchor: 'not-yet-covered',
    source: 'C12:1039',
  },
  {
    module: 'Tracer',
    disposition: 'standard',
    target:
      'the OpenTelemetry Trace API (`@opentelemetry/api`) used directly, with `traced("name", op)` from `@better-effect/otel` for spans around ops (CC-07, ST-16, ST-1…',
    anchor: 'not-yet-covered',
    source: 'C12:1109',
  },
  {
    module: 'Trie',
    disposition: 'out-of-scope',
    target:
      'a `Map<string, V>` with `startsWith` filtering for small sets; a trie library for large ones',
    anchor: 'not-yet-covered',
    source: 'C12:1194',
  },
  {
    module: 'Tuple',
    disposition: 'platform',
    target: 'array literals with `as const`, tuple types, destructuring and spread',
    anchor: 'not-yet-covered',
    source: 'C12:1291',
  },
  {
    module: 'TxChunk',
    disposition: 'not-needed',
    target: 'a plain array in a variable, updated with native array methods in a synchronous block',
    anchor: 'not-yet-covered',
    source: 'C12:1365',
  },
  {
    module: 'TxDeferred',
    disposition: 'package',
    target:
      '`@better-effect/sync` `deferred<A, E>()` (a signal-aware layer over `Promise.withResolvers`)',
    anchor: 'not-yet-covered',
    source: 'C12:1449',
  },
  {
    module: 'TxHashMap',
    disposition: 'not-needed',
    target: 'a `Map` in a variable or a dep, updated in a synchronous block',
    anchor: 'not-yet-covered',
    source: 'C12:1495',
  },
  {
    module: 'TxHashSet',
    disposition: 'not-needed',
    target:
      'a `Set` in a variable or a dep, with the ES2025 set methods, updated in a synchronous block',
    anchor: 'not-yet-covered',
    source: 'C12:1610',
  },
  {
    module: 'TxPriorityQueue',
    disposition: 'out-of-scope',
    target:
      'a binary heap from a heap library (or a sorted array for small sizes) in a variable; a `gate` from `@better-effect/sync` (N-C09-03) when a consumer must wait f…',
    anchor: 'not-yet-covered',
    source: 'C12:1697',
  },
  {
    module: 'TxPubSub',
    disposition: 'new-in-be',
    target:
      '`@better-effect/sync` `topic<T>({ capacity, overflow, replay })` (proposal N-C10-02, reused)',
    anchor: 'not-yet-covered',
    source: 'C12:1776',
  },
  {
    module: 'TxQueue',
    disposition: 'package',
    target:
      '`@better-effect/sync` `channel<T>({ capacity, overflow })` (same mapping as the Queue module, batch C10)',
    anchor: 'not-yet-covered',
    source: 'C12:1826',
  },
  {
    module: 'TxReentrantLock',
    disposition: 'package',
    target:
      '`@better-effect/sync` `semaphore(n)` used as a read/write lock: a reader takes 1 permit, a writer takes all `n`',
    anchor: 'not-yet-covered',
    source: 'C12:1902',
  },
  {
    module: 'TxRef',
    disposition: 'not-needed',
    target:
      'a plain variable (`let`) or a `{ current: T }` holder; updates in a synchronous block are atomic',
    anchor: 'not-yet-covered',
    source: 'C12:1965',
  },
  {
    module: 'TxSemaphore',
    disposition: 'package',
    target:
      '`@better-effect/sync` `semaphore(permits)`; permits are `Disposable` and released by `using`',
    anchor: 'not-yet-covered',
    source: 'C12:2018',
  },
  {
    module: 'TxSubscriptionRef',
    disposition: 'open',
    target:
      'Q-C12-01 (same decision as SubscriptionRef): `observable<T>(initial)` in `@better-effect/sync`, or the composition of a variable and `topic<T>({ replay: 1 })`…',
    anchor: 'not-yet-covered',
    source: 'C12:2068',
  },
  {
    module: 'Types',
    disposition: 'platform',
    target:
      'TypeScript built-in utility types (`Extract`, `Exclude`, `NoInfer`, `Pick`, `Omit`, mapped-type modifiers) written inline; `ValueOf` / `ErrorOf` / `Deps` in `@…',
    anchor: 'not-yet-covered',
    source: 'C12:2123',
  },
  {
    module: 'UndefinedOr',
    disposition: 'platform',
    target: '`??`, `?.`, `if (x === undefined)` and control-flow narrowing',
    anchor: 'not-yet-covered',
    source: 'C12:2234',
  },
  {
    module: 'Unify',
    disposition: 'not-needed',
    target:
      'declared specs: `op<{ errors: NotFound | DbError; deps: { db: Db } }>()` states the union once, so there is nothing to unify (DL-02)',
    anchor: 'not-yet-covered',
    source: 'C12:2282',
  },
  {
    module: 'Utils',
    disposition: 'not-needed',
    target: 'native `async` / `await` with `await use(sub)`; native stack traces (QG-02)',
    anchor: 'not-yet-covered',
    source: 'C12:2335',
  },
  {
    module: 'Version',
    disposition: 'not-needed',
    target:
      'no runtime version registry; the version is a build-time constant that `@better-effect/otel` attaches as the ST-42 version attribute',
    anchor: 'not-yet-covered',
    source: 'C12:2377',
  },
];
