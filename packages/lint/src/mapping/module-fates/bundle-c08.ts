import type { ModuleFate } from '../entry-types.ts';

export const BUNDLE_C08_FATES: readonly ModuleFate[] = Object.freeze([
  Object.freeze({
    module: 'Arbitrary',
    disposition: 'out-of-scope',
    target:
      '`fast-check` arbitraries built from the migrated schema, with `fc.anything().filter(...)` and the schema guard for the rest; bodies call `run(op, deps)`',
    anchor: 'not-yet-covered',
    source: 'C08:9',
  }),
  Object.freeze({
    module: 'Array',
    disposition: 'platform',
    target:
      'native `Array.prototype` methods (ES2023 copying methods, ES2025 iterator helpers and Set methods), `Object.groupBy`, spread and destructuring',
    anchor: 'not-yet-covered',
    source: 'C08:100',
  }),
  Object.freeze({
    module: 'BigDecimal',
    disposition: 'out-of-scope',
    target:
      '`big.js` with `Big.DP` and `Big.RM` set from the old scale and rounding, or integer minor units in `bigint`',
    anchor: 'not-yet-covered',
    source: 'C08:393',
  }),
  Object.freeze({
    module: 'BigInt',
    disposition: 'platform',
    target:
      'native `bigint` operators and `BigInt()`; a few number-theory helpers are left to a math utility library',
    anchor: 'not-yet-covered',
    source: 'C08:507',
  }),
  Object.freeze({
    module: 'Boolean',
    disposition: 'platform',
    target: 'native boolean operators (`!`, `&&`, `||`, `!==`) and `if`',
    anchor: 'not-yet-covered',
    source: 'C08:604',
  }),
  Object.freeze({
    module: 'Brand',
    disposition: 'standard',
    target:
      'the brand feature of the Standard Schema validator used through `@better-effect/schema` (`decode(schema)` yields the branded type); a pure type-level brand is a plain TS intersection',
    anchor: 'not-yet-covered',
    source: 'C08:660',
  }),
  Object.freeze({
    module: 'ByteSize',
    disposition: 'not-needed',
    target:
      'a plain `number` (or `bigint`) of bytes; `Intl.NumberFormat` unit formatting for display',
    anchor: 'not-yet-covered',
    source: 'C08:712',
  }),
  Object.freeze({
    module: 'Bytes',
    disposition: 'platform',
    target: '`Uint8Array` / `Blob` APIs and a short loop',
    anchor: 'not-yet-covered',
    source: 'C08:832',
  }),
  Object.freeze({
    module: 'Cache',
    disposition: 'package',
    target: '`@better-effect/cache` `memo(op, { key, ttl(result), inFlight, capacity })`',
    anchor: 'cache-memo',
    source: 'C08:859',
  }),
  Object.freeze({
    module: 'Cause',
    disposition: 'not-needed',
    target:
      'the `kind` of the `Result` that `run` and `settle` return: `ok`, `failure`, `defect` or `aborted` (no cause tree: DL-27, CC-01)',
    anchor: 'error-handling',
    source: 'C08:899',
  }),
  Object.freeze({
    module: 'Channel',
    disposition: 'not-needed',
    target:
      'no channel abstraction; sources are `AsyncIterable<T>` / `ReadableStream<T>`, transforms are async generators or `TransformStream`, sinks are `WritableStream` or a `for await` loop',
    anchor: 'not-yet-covered',
    source: 'C08:1029',
  }),
  Object.freeze({
    module: 'ChannelSchema',
    disposition: 'package',
    target:
      '`@better-effect/stream` `mapOp` (name proposed, N-C08-05) combined with `@better-effect/schema` `decode(schema)`',
    anchor: 'not-yet-covered',
    source: 'C08:1278',
  }),
  Object.freeze({
    module: 'Chunk',
    disposition: 'not-needed',
    target:
      'plain `readonly T[]` with native array methods (no implicit chunking in `@better-effect/stream`)',
    anchor: 'not-yet-covered',
    source: 'C08:1305',
  }),
  Object.freeze({
    module: 'Clock',
    disposition: 'core',
    target:
      'ambient `now()` / `sleep()` on the op context, overridable per `run` and with `@better-effect/test` `fakeClock` (DL-08, CC-04, B-03)',
    anchor: 'time',
    source: 'C08:1495',
  }),
  Object.freeze({
    module: 'Codegen',
    disposition: 'tooling',
    target:
      'not shipped as a library; `@better-effect/codemod` uses a TypeScript AST/printer library internally, and application-level generators (OpenAPI, SQL, protobuf clients) remain ecosystem tools',
    anchor: 'not-yet-covered',
    source: 'C08:1526',
  }),
  Object.freeze({
    module: 'Combiner',
    disposition: 'not-needed',
    target: 'a plain binary function `(a: A, b: A) => A` passed to `reduce`',
    anchor: 'not-yet-covered',
    source: 'C08:1587',
  }),
  Object.freeze({
    module: 'Config',
    disposition: 'package',
    target:
      '`@better-effect/config` `config(schema, source)` returning `Op<Config, ConfigError>`; value shapes come from the Standard Schema validator',
    anchor: 'not-yet-covered',
    source: 'C08:1635',
  }),
  Object.freeze({
    module: 'ConfigProvider',
    disposition: 'package',
    target:
      'the `source` argument of `@better-effect/config` `config(schema, source)`: a plain object (for example `process.env`) or a small source function',
    anchor: 'not-yet-covered',
    source: 'C08:1727',
  }),
  Object.freeze({
    module: 'Console',
    disposition: 'platform',
    target:
      'the global `console` (WHATWG Console Standard), or an injected logger port in `deps` when output must be captured',
    anchor: 'not-yet-covered',
    source: 'C08:1783',
  }),
  Object.freeze({
    module: 'Context',
    disposition: 'not-needed',
    target:
      'a plain deps object type declared per op (`{ db: Db; log: Log }`), built once by `wire` of `@better-effect/wire` and narrowed with `provide` (CC-03)',
    anchor: 'services-wire',
    source: 'C08:1848',
  }),
  Object.freeze({
    module: 'Cron',
    disposition: 'out-of-scope',
    target: '`croner` for parsing and next runs, or the platform scheduler for recurring jobs',
    anchor: 'not-yet-covered',
    source: 'C08:1931',
  }),
  Object.freeze({
    module: 'Data',
    disposition: 'core',
    target:
      "`NamedError('X')<{…}>` for errors; everything else is plain TypeScript (classes, `readonly` object types, discriminated unions)",
    anchor: 'tagged-errors',
    source: 'C08:1988',
  }),
  Object.freeze({
    module: 'DateTime',
    disposition: 'platform',
    target:
      '`Temporal.Instant` / `Temporal.ZonedDateTime` / `Temporal.PlainDate` and `Intl.DateTimeFormat`; the current time comes from the ambient `now()` of `@better-effect/core`',
    anchor: 'not-yet-covered',
    source: 'C08:2025',
  }),
  Object.freeze({
    module: 'Deferred',
    disposition: 'package',
    target:
      '`@better-effect/sync` `deferred` (thin, signal-aware layer over `Promise.withResolvers`)',
    anchor: 'not-yet-covered',
    source: 'C08:2221',
  }),
  Object.freeze({
    module: 'Differ',
    disposition: 'not-needed',
    target:
      'no fiber-local state to fork and merge (DL-01); application-level diffing uses a JSON diff/patch library',
    anchor: 'not-yet-covered',
    source: 'C08:2286',
  }),
  Object.freeze({
    module: 'Duration',
    disposition: 'platform',
    target:
      'plain milliseconds (`number`) in every better-effect API; `Temporal.Duration` for ISO-8601 and calendar-aware durations; `Intl.DurationFormat` for display',
    anchor: 'time',
    source: 'C08:2317',
  }),
  Object.freeze({
    module: 'Effect',
    disposition: 'core',
    target:
      '`@better-effect/core`: `op` with `use` and `fail`, `run`, `recover`, `mapError`, `map`, `tap`, `orElse`, `provide`, `scope`, `all`, `race`, `timeout`, `settle`',
    anchor: 'generators',
    source: 'C08:2460',
  }),
  Object.freeze({
    module: 'Effectable',
    disposition: 'not-needed',
    target:
      'an `Op` is a function; anything that wants to "be an op" exposes one as a property or is one',
    anchor: 'not-yet-covered',
    source: 'C08:2828',
  }),
  Object.freeze({
    module: 'Equal',
    disposition: 'not-needed',
    target:
      "`===` / `Object.is` for identity, explicit key functions where better-effect compares (`memo`'s `key`), and a deep-equal function from the test runner or a utility library where structure matters",
    anchor: 'not-yet-covered',
    source: 'C08:2861',
  }),
  Object.freeze({
    module: 'Equivalence',
    disposition: 'not-needed',
    target: 'a plain function `(a: T, b: T) => boolean`',
    anchor: 'not-yet-covered',
    source: 'C08:2909',
  }),
]);
