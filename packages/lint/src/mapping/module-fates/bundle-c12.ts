import type { ModuleFate } from '../entry-types.ts';

export const BUNDLE_C12_FATES: readonly ModuleFate[] = Object.freeze([
  Object.freeze({
    module: 'Stream',
    disposition: 'package',
    target:
      '`@better-effect/stream`: a small operator set over `AsyncIterable<T>` / `ReadableStream<T>` (`map`, `filter`, `tap`, `mapOp`, `scan`, `merge`, `switchMap`, `buffer`, `batch`, `throttle`, `takeUntil`, `splitLines`; terminals `collect`, `forEach`, `drain`), async generators for everything else',
    anchor: 'not-yet-covered',
    source: 'C12:11',
  }),
  Object.freeze({
    module: 'String',
    disposition: 'platform',
    target:
      '`String.prototype` methods, template literals and the built-in `Capitalize` / `Uppercase` types; a case-conversion utility for the `fooCase` family',
    anchor: 'not-yet-covered',
    source: 'C12:459',
  }),
  Object.freeze({
    module: 'Struct',
    disposition: 'platform',
    target:
      'object spread, rest destructuring, `Object.entries` / `Object.fromEntries`, and the built-in `Pick` / `Omit` types',
    anchor: 'not-yet-covered',
    source: 'C12:638',
  }),
  Object.freeze({
    module: 'SubscriptionRef',
    disposition: 'open',
    target:
      'a variable for the current value, `topic<T>({ replay: 1 })` for its changes and `semaphore(1)` around updates that span an `await`, both from `@better-effect/sync`',
    anchor: 'not-yet-covered',
    source: 'C12:726',
  }),
  Object.freeze({
    module: 'Supervisor',
    disposition: 'not-needed',
    target:
      'no fibers to supervise (DL-01); `scope` in `@better-effect/core` owns its children, and OpenTelemetry spans via `traced` are the lifecycle record',
    anchor: 'not-yet-covered',
    source: 'C12:800',
  }),
  Object.freeze({
    module: 'Symbol',
    disposition: 'platform',
    target: '`typeof x === "symbol"`',
    anchor: 'not-yet-covered',
    source: 'C12:846',
  }),
  Object.freeze({
    module: 'SynchronizedRef',
    disposition: 'package',
    target:
      'a `{ current: T }` holder guarded by `@better-effect/sync` `semaphore(1)` for updates that span an `await`',
    anchor: 'not-yet-covered',
    source: 'C12:875',
  }),
  Object.freeze({
    module: 'Take',
    disposition: 'not-needed',
    target:
      '`IteratorResult<T>` from the iteration protocol; over a `@better-effect/sync` `channel`, closing the channel is the end marker',
    anchor: 'not-yet-covered',
    source: 'C12:944',
  }),
  Object.freeze({
    module: 'Terminal',
    disposition: 'platform',
    target:
      '`node:readline/promises` and `process.stdin` / `process.stdout` (Node, Bun, Deno), behind a small port type in `deps` where tests need a fake; prompt UIs come from a prompt library',
    anchor: 'not-yet-covered',
    source: 'C12:984',
  }),
  Object.freeze({
    module: 'TextDiff',
    disposition: 'out-of-scope',
    target:
      '`diff` (`diffLines`, `createTwoFilesPatch`, `applyPatch`); better-effect ships no diff algorithm',
    anchor: 'not-yet-covered',
    source: 'C12:1039',
  }),
  Object.freeze({
    module: 'Tracer',
    disposition: 'standard',
    target:
      'the OpenTelemetry Trace API (`@opentelemetry/api`) used directly, with `traced("name", op)` from `@better-effect/otel` for spans around ops (CC-07, ST-16, ST-17)',
    anchor: 'not-yet-covered',
    source: 'C12:1109',
  }),
  Object.freeze({
    module: 'Trie',
    disposition: 'out-of-scope',
    target:
      'the `Trie` of `mnemonist`; a `Map<string, V>` with `startsWith` filtering is enough for small sets',
    anchor: 'not-yet-covered',
    source: 'C12:1194',
  }),
  Object.freeze({
    module: 'Tuple',
    disposition: 'platform',
    target: 'array literals with `as const`, tuple types, destructuring and spread',
    anchor: 'not-yet-covered',
    source: 'C12:1291',
  }),
  Object.freeze({
    module: 'TxChunk',
    disposition: 'not-needed',
    target: 'a plain array in a variable, updated with native array methods in a synchronous block',
    anchor: 'not-yet-covered',
    source: 'C12:1365',
  }),
  Object.freeze({
    module: 'TxDeferred',
    disposition: 'package',
    target:
      '`@better-effect/sync` `deferred<A, E>()` (a signal-aware layer over `Promise.withResolvers`)',
    anchor: 'not-yet-covered',
    source: 'C12:1449',
  }),
  Object.freeze({
    module: 'TxHashMap',
    disposition: 'not-needed',
    target: 'a `Map` in a variable or a dep, updated in a synchronous block',
    anchor: 'not-yet-covered',
    source: 'C12:1495',
  }),
  Object.freeze({
    module: 'TxHashSet',
    disposition: 'not-needed',
    target:
      'a `Set` in a variable or a dep, with the ES2025 set methods, updated in a synchronous block',
    anchor: 'not-yet-covered',
    source: 'C12:1610',
  }),
  Object.freeze({
    module: 'TxPriorityQueue',
    disposition: 'out-of-scope',
    target:
      'a `mnemonist` `Heap` kept in a variable, plus one `semaphore(1)` when the update awaits (rule MG-03)',
    anchor: 'not-yet-covered',
    source: 'C12:1697',
  }),
  Object.freeze({
    module: 'TxPubSub',
    disposition: 'new-in-be',
    target:
      '`@better-effect/sync` `topic<T>({ capacity, overflow, replay })` (proposal N-C10-02, reused)',
    anchor: 'not-yet-covered',
    source: 'C12:1776',
  }),
  Object.freeze({
    module: 'TxQueue',
    disposition: 'package',
    target:
      '`@better-effect/sync` `channel<T>({ capacity, overflow })` (same mapping as the Queue module, batch C10)',
    anchor: 'not-yet-covered',
    source: 'C12:1826',
  }),
  Object.freeze({
    module: 'TxReentrantLock',
    disposition: 'package',
    target:
      '`@better-effect/sync` `semaphore(n)` used as a read/write lock: a reader takes 1 permit, a writer takes all `n`',
    anchor: 'not-yet-covered',
    source: 'C12:1902',
  }),
  Object.freeze({
    module: 'TxRef',
    disposition: 'not-needed',
    target:
      'a plain variable (`let`) or a `{ current: T }` holder; updates in a synchronous block are atomic',
    anchor: 'not-yet-covered',
    source: 'C12:1965',
  }),
  Object.freeze({
    module: 'TxSemaphore',
    disposition: 'package',
    target:
      '`@better-effect/sync` `semaphore(permits)`; permits are `Disposable` and released by `using`',
    anchor: 'not-yet-covered',
    source: 'C12:2018',
  }),
  Object.freeze({
    module: 'TxSubscriptionRef',
    disposition: 'open',
    target:
      'a variable for the current value, `topic<T>({ replay: 1 })` for its changes and `semaphore(1)` around updates that span an `await`, both from `@better-effect/sync`',
    anchor: 'not-yet-covered',
    source: 'C12:2068',
  }),
  Object.freeze({
    module: 'Types',
    disposition: 'platform',
    target:
      'TypeScript built-in utility types (`Extract`, `Exclude`, `NoInfer`, `Pick`, `Omit`, mapped-type modifiers) written inline; `ValueOf` / `ErrorOf` / `Deps` in `@better-effect/core` for ops',
    anchor: 'not-yet-covered',
    source: 'C12:2123',
  }),
  Object.freeze({
    module: 'UndefinedOr',
    disposition: 'platform',
    target: '`??`, `?.`, `if (x === undefined)` and control-flow narrowing',
    anchor: 'not-yet-covered',
    source: 'C12:2234',
  }),
  Object.freeze({
    module: 'Unify',
    disposition: 'not-needed',
    target:
      "declared specs: `op<{ errors: NotFound | DbError; deps: { db: Db } }>('loadUser')` states the union once, so there is nothing to unify (DL-02)",
    anchor: 'not-yet-covered',
    source: 'C12:2282',
  }),
  Object.freeze({
    module: 'Utils',
    disposition: 'not-needed',
    target: 'native `async` / `await` with `await use(sub)`; native stack traces (QG-02)',
    anchor: 'not-yet-covered',
    source: 'C12:2335',
  }),
  Object.freeze({
    module: 'Version',
    disposition: 'not-needed',
    target:
      'no runtime version registry; the version is a build-time constant that `@better-effect/otel` attaches as the ST-42 version attribute',
    anchor: 'not-yet-covered',
    source: 'C12:2377',
  }),
]);
