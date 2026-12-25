import type { ModuleFate } from '../entry-types.ts';

export const BUNDLE_C11_FATES: readonly ModuleFate[] = Object.freeze([
  Object.freeze({
    module: 'Record',
    disposition: 'platform',
    target:
      '`Object.entries` / `Object.fromEntries` / `Object.keys` / `Object.hasOwn` / `Object.groupBy`, spread and rest destructuring (or a `Map` when keys are dynamic)',
    anchor: 'not-yet-covered',
    source: 'C11:11',
  }),
  Object.freeze({
    module: 'Redactable',
    disposition: 'not-needed',
    target:
      "`toJSON()` (and Node's `util.inspect.custom`) on the class that holds the sensitive field, plus redaction paths in the logger; secrets themselves use the `redacted` wrapper proposed for `@better-effect/config`",
    anchor: 'not-yet-covered',
    source: 'C11:142',
  }),
  Object.freeze({
    module: 'Redacted',
    disposition: 'new-in-be',
    target:
      '`@better-effect/config` `redacted(value)` / `reveal(secret)` / type `Redacted<T>` (proposal recorded in the page batches; reused here)',
    anchor: 'not-yet-covered',
    source: 'C11:195',
  }),
  Object.freeze({
    module: 'Reducer',
    disposition: 'not-needed',
    target: '`Array.prototype.reduce(fn, initial)` with a plain function and a plain initial value',
    anchor: 'not-yet-covered',
    source: 'C11:238',
  }),
  Object.freeze({
    module: 'Ref',
    disposition: 'platform',
    target:
      'a plain variable (`let`) or a `{ current: T }` holder; `semaphore(1)` from `@better-effect/sync` around updates that span an `await`',
    anchor: 'not-yet-covered',
    source: 'C11:282',
  }),
  Object.freeze({
    module: 'References',
    disposition: 'not-needed',
    target:
      "no ambient reference system: logging settings live on the application's logger, tracing settings on the OpenTelemetry SDK and its context, run options on `run(op, deps, { signal, clock })`",
    anchor: 'not-yet-covered',
    source: 'C11:356',
  }),
  Object.freeze({
    module: 'RegExp',
    disposition: 'platform',
    target: 'the global `RegExp`, `instanceof RegExp`, and `RegExp.escape` (ES2025)',
    anchor: 'not-yet-covered',
    source: 'C11:441',
  }),
  Object.freeze({
    module: 'Request',
    disposition: 'package',
    target:
      "`@better-effect/cache` `batch(loader)`: the request is the key you pass to the batched function, completion is the loader's return value",
    anchor: 'not-yet-covered',
    source: 'C11:481',
  }),
  Object.freeze({
    module: 'RequestResolver',
    disposition: 'package',
    target:
      '`@better-effect/cache` `batch(loader, options)`; caching by wrapping with `memo`; tracing with `traced`',
    anchor: 'not-yet-covered',
    source: 'C11:546',
  }),
  Object.freeze({
    module: 'Resource',
    disposition: 'new-in-be',
    target:
      '`@better-effect/wire` `lazy()` handle with `refresh()` (proposal N-C09-05); automatic refresh via `repeat` from `@better-effect/schedule`',
    anchor: 'not-yet-covered',
    source: 'C11:604',
  }),
  Object.freeze({
    module: 'Result',
    disposition: 'core',
    target:
      "`Result<A, E>`, `ok`, `err` in `@better-effect/core`; everything else is `if (r.kind === 'ok')` and ordinary expressions",
    anchor: 'not-yet-covered',
    source: 'C11:642',
  }),
  Object.freeze({
    module: 'Runtime',
    disposition: 'new-in-be',
    target:
      'the process-main recipe (`airlocks/main.ts`) `runMain(op, deps, { exitCode? })` (proposal recorded in the page batches; reused here)',
    anchor: 'not-yet-covered',
    source: 'C11:769',
  }),
  Object.freeze({
    module: 'Schedule',
    disposition: 'package',
    target:
      'the options `times`, `delay`, `policy`, `retryOnError` and `retryIf` of `retry` in `@better-effect/schedule`; a `policy` is a function that returns the wait',
    anchor: 'retry',
    source: 'C11:812',
  }),
  Object.freeze({
    module: 'Scheduler',
    disposition: 'not-needed',
    target:
      'the JavaScript event loop (no own scheduler: DL-01, G2 3.1); the deterministic scheduler lives only in `@better-effect/test`',
    anchor: 'not-yet-covered',
    source: 'C11:911',
  }),
  Object.freeze({
    module: 'Schema',
    disposition: 'standard',
    target:
      'any Standard Schema v1 validator, used through `@better-effect/schema` `decode(schema)` → `(input) => Op<A, ParseError>` (DL-03)',
    anchor: 'not-yet-covered',
    source: 'C11:966',
  }),
  Object.freeze({
    module: 'SchemaAST',
    disposition: 'not-needed',
    target:
      "no own AST: the portable description of a schema is JSON Schema (`toJsonSchema(schema)` or the Standard JSON Schema interface); deeper introspection is the validator's own API",
    anchor: 'not-yet-covered',
    source: 'C11:2401',
  }),
  Object.freeze({
    module: 'SchemaGetter',
    disposition: 'not-needed',
    target:
      "a plain function passed to the validator's `v.transform(fn)` / `v.pipe(S, schema)`; most catalogue entries are one platform call",
    anchor: 'not-yet-covered',
    source: 'C11:2787',
  }),
  Object.freeze({
    module: 'SchemaIssue',
    disposition: 'standard',
    target:
      'the flat Standard Schema `issues` array (`{ message, path }`), carried by `@better-effect/schema` `ParseError`',
    anchor: 'not-yet-covered',
    source: 'C11:2950',
  }),
  Object.freeze({
    module: 'SchemaParser',
    disposition: 'package',
    target:
      '`@better-effect/schema` `decode(schema)` → `(input: unknown) => Op<A, ParseError>`; `run` from `@better-effect/core` choose the result style',
    anchor: 'not-yet-covered',
    source: 'C11:3066',
  }),
  Object.freeze({
    module: 'SchemaRepresentation',
    disposition: 'not-needed',
    target:
      'JSON Schema as the one portable representation: emit with the validator (`toJsonSchema(schema)`) or the Standard JSON Schema interface; validate against received JSON Schema with a JSON Schema validator',
    anchor: 'not-yet-covered',
    source: 'C11:3153',
  }),
  Object.freeze({
    module: 'SchemaTransformation',
    disposition: 'not-needed',
    target:
      "the validator's `v.transform(fn)` / `v.pipe(S, schema)` for the decode direction, `recover` / `mapError` on the decode op for middleware",
    anchor: 'not-yet-covered',
    source: 'C11:3499',
  }),
  Object.freeze({
    module: 'Scope',
    disposition: 'core',
    target:
      '`scope(async (s) => …)` and `resource(acquire, release)` in `@better-effect/core`, with `using` / `await using` and `AsyncDisposableStack` from the platform (CC-05)',
    anchor: 'resources',
    source: 'C11:3640',
  }),
  Object.freeze({
    module: 'ScopedCache',
    disposition: 'new-in-be',
    target:
      '`@better-effect/wire` `resourceMap((key) => wire({…}), { idleTtl, capacity })` (proposal N-C09-04)',
    anchor: 'not-yet-covered',
    source: 'C11:3705',
  }),
  Object.freeze({
    module: 'ScopedRef',
    disposition: 'new-in-be',
    target: '`@better-effect/wire` `lazy()` handle with `refresh()` (proposal N-C09-05)',
    anchor: 'not-yet-covered',
    source: 'C11:3758',
  }),
  Object.freeze({
    module: 'SemVer',
    disposition: 'out-of-scope',
    target:
      'a semver library used directly (`semver.parse`, `semver.compare`, `semver.inc`); better-effect ships no version type',
    anchor: 'not-yet-covered',
    source: 'C11:3794',
  }),
  Object.freeze({
    module: 'SemVerRange',
    disposition: 'out-of-scope',
    target:
      'a semver library used directly (`semver.satisfies`, `semver.maxSatisfying`, `new semver.Range(…)`)',
    anchor: 'not-yet-covered',
    source: 'C11:3927',
  }),
  Object.freeze({
    module: 'Semaphore',
    disposition: 'package',
    target:
      '`@better-effect/sync` `semaphore(permits)`; permits are `Disposable`, released by `using`',
    anchor: 'not-yet-covered',
    source: 'C11:4005',
  }),
  Object.freeze({
    module: 'Sink',
    disposition: 'package',
    target:
      '`@better-effect/stream` terminal operators `collect`, `forEach`, `drain` (each returns an `Op`), a `for await` loop for custom folds, and `WritableStream` / `pipeTo` for byte sinks',
    anchor: 'not-yet-covered',
    source: 'C11:4057',
  }),
  Object.freeze({
    module: 'StandardSchema',
    disposition: 'standard',
    target:
      'the Standard Schema specification itself: `import type { StandardSchemaV1 } from "@standard-schema/spec"`; `@better-effect/schema` consumes it directly',
    anchor: 'not-yet-covered',
    source: 'C11:4235',
  }),
  Object.freeze({
    module: 'Stdio',
    disposition: 'platform',
    target:
      '`process.argv`, `process.stdin` / `stdout` / `stderr` (as Web Streams via `Readable.toWeb` / `Writable.toWeb`), `isTTY`; a small I/O port in `deps` when it must be faked',
    anchor: 'not-yet-covered',
    source: 'C11:4284',
  }),
]);
