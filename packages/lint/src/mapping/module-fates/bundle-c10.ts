import type { ModuleFate } from '../entry-types.ts';

export const BUNDLE_C10_FATES: readonly ModuleFate[] = Object.freeze([
  Object.freeze({
    module: 'LogLevel',
    disposition: 'standard',
    target:
      "OpenTelemetry `SeverityNumber` (Logs data model), or the level names of the application's logger",
    anchor: 'not-yet-covered',
    source: 'C10:11',
  }),
  Object.freeze({
    module: 'ManagedRuntime',
    disposition: 'package',
    target:
      "`@better-effect/wire` `wire({…}, { onBuildFailure: 'keep' })` at module level, built on first run and kept (DL-32, SP-14, DV-34)",
    anchor: 'runtime-lazy',
    source: 'C10:76',
  }),
  Object.freeze({
    module: 'Match',
    disposition: 'platform',
    target:
      '`switch` on the discriminant with a `satisfies never` default (TypeScript narrowing); `recover` in `@better-effect/core` for tagged errors',
    anchor: 'not-yet-covered',
    source: 'C10:115',
  }),
  Object.freeze({
    module: 'Metric',
    disposition: 'standard',
    target:
      'OpenTelemetry Metrics API (`metrics.getMeter(name).createCounter(…)` and friends) called directly (CC-07, ST-16)',
    anchor: 'not-yet-covered',
    source: 'C10:256',
  }),
  Object.freeze({
    module: 'MutableHashMap',
    disposition: 'platform',
    target: '`Map`',
    anchor: 'not-yet-covered',
    source: 'C10:395',
  }),
  Object.freeze({
    module: 'MutableHashSet',
    disposition: 'platform',
    target: '`Set`',
    anchor: 'not-yet-covered',
    source: 'C10:464',
  }),
  Object.freeze({
    module: 'MutableList',
    disposition: 'platform',
    target:
      'a plain array used as a queue (`push`, `shift`, `splice`), or `@better-effect/sync` `channel` when consumers must wait',
    anchor: 'not-yet-covered',
    source: 'C10:517',
  }),
  Object.freeze({
    module: 'MutableRef',
    disposition: 'platform',
    target: 'a `let` variable, or a `{ current: T }` object when the cell must be shared',
    anchor: 'not-yet-covered',
    source: 'C10:596',
  }),
  Object.freeze({
    module: 'Newtype',
    disposition: 'platform',
    target:
      "a TypeScript branded intersection type: `type UserId = string & { readonly __brand: 'UserId' }`",
    anchor: 'not-yet-covered',
    source: 'C10:664',
  }),
  Object.freeze({
    module: 'NonEmptyIterable',
    disposition: 'platform',
    target: 'the tuple type `readonly [T, ...T[]]` and destructuring',
    anchor: 'not-yet-covered',
    source: 'C10:720',
  }),
  Object.freeze({
    module: 'Number',
    disposition: 'platform',
    target: 'arithmetic operators, `Math`, `Number`',
    anchor: 'not-yet-covered',
    source: 'C10:763',
  }),
  Object.freeze({
    module: 'Optic',
    disposition: 'not-needed',
    target:
      'object and array spread for shallow updates, `structuredClone` plus assignment or an immutable-update library for deep ones',
    anchor: 'not-yet-covered',
    source: 'C10:859',
  }),
  Object.freeze({
    module: 'Option',
    disposition: 'platform',
    target: '`T | undefined` with `??`, `?.`, `if (x !== undefined)` and control-flow narrowing',
    anchor: 'not-yet-covered',
    source: 'C10:951',
  }),
  Object.freeze({
    module: 'Order',
    disposition: 'platform',
    target:
      'a comparator function `(a: T, b: T) => number` passed to `toSorted`; `Intl.Collator` for text',
    anchor: 'not-yet-covered',
    source: 'C10:1128',
  }),
  Object.freeze({
    module: 'Ordering',
    disposition: 'platform',
    target:
      'the number returned by a comparator (`negative | 0 | positive`), as `Array.prototype.sort` defines it',
    anchor: 'not-yet-covered',
    source: 'C10:1218',
  }),
  Object.freeze({
    module: 'PartitionedSemaphore',
    disposition: 'new-in-be',
    target:
      '`@better-effect/sync` `semaphore(n)` with a `partition` option on `acquire` (proposal N-C10-01)',
    anchor: 'not-yet-covered',
    source: 'C10:1260',
  }),
  Object.freeze({
    module: 'Path',
    disposition: 'platform',
    target:
      '`node:path` (available on Node, Bun, Deno and Cloudflare Workers with Node compatibility), `node:url` for file URLs, `URL` for web paths',
    anchor: 'not-yet-covered',
    source: 'C10:1307',
  }),
  Object.freeze({
    module: 'PathFilter',
    disposition: 'out-of-scope',
    target: '`picomatch` for globs, plus `ignore` for gitignore-style rules',
    anchor: 'not-yet-covered',
    source: 'C10:1359',
  }),
  Object.freeze({
    module: 'Pipeable',
    disposition: 'not-needed',
    target:
      'call the function: `recover(timeout(op, 500), handlers)`; there is no `v.pipe()` (CC-08)',
    anchor: 'not-yet-covered',
    source: 'C10:1435',
  }),
  Object.freeze({
    module: 'PlatformError',
    disposition: 'core',
    target:
      "application-defined `NamedError` errors created in the `classify` option of `airlock`, from the native error's `code` (linked to Q-C09-03)",
    anchor: 'not-yet-covered',
    source: 'C10:1482',
  }),
  Object.freeze({
    module: 'Pool',
    disposition: 'open',
    target:
      "Q-C10-02: ship a `pool` in `@better-effect/sync`, or rely on the pools that client libraries already have (today's answer: the client's own pool)",
    anchor: 'not-yet-covered',
    source: 'C10:1524',
  }),
  Object.freeze({
    module: 'Predicate',
    disposition: 'platform',
    target:
      'TypeScript type-guard functions `(x: unknown): x is T`, `typeof`, `instanceof`, `Array.isArray`, `in`, and the boolean operators',
    anchor: 'not-yet-covered',
    source: 'C10:1581',
  }),
  Object.freeze({
    module: 'PrimaryKey',
    disposition: 'not-needed',
    target:
      'an explicit key function option where a key is needed (`memo(op, { key })`, `batch(loader)`), or an `id` field',
    anchor: 'not-yet-covered',
    source: 'C10:1730',
  }),
  Object.freeze({
    module: 'PubSub',
    disposition: 'new-in-be',
    target:
      '`@better-effect/sync` `topic<T>({ capacity, overflow, replay })` with `publish` and `subscribe()` (proposal N-C10-02); `EventTarget` when no backpressure or as…',
    anchor: 'not-yet-covered',
    source: 'C10:1772',
  }),
  Object.freeze({
    module: 'Pull',
    disposition: 'not-needed',
    target:
      'the iterator protocol: `await iterator.next()` returns `{ done, value }`; `for await` consumes it',
    anchor: 'not-yet-covered',
    source: 'C10:1857',
  }),
  Object.freeze({
    module: 'Queue',
    disposition: 'package',
    target: '`@better-effect/sync` `channel<T>({ capacity, overflow })` (G1 parity table)',
    anchor: 'not-yet-covered',
    source: 'C10:1927',
  }),
  Object.freeze({
    module: 'Random',
    disposition: 'platform',
    target:
      '`random()` from the op context for non-security randomness, `crypto.getRandomValues` / `crypto.randomUUID` for anything security-relevant; a test seeds it with `run(op, deps, { random: fakeRandom({ seed }) })`',
    anchor: 'not-yet-covered',
    source: 'C10:2019',
  }),
  Object.freeze({
    module: 'Rational',
    disposition: 'out-of-scope',
    target:
      'a reduced `{ num: bigint; den: bigint }` pair with a positive `den`, in `src/migrated/rational.ts`',
    anchor: 'not-yet-covered',
    source: 'C10:2074',
  }),
  Object.freeze({
    module: 'RcMap',
    disposition: 'new-in-be',
    target:
      '`@better-effect/wire` `resourceMap((key) => resource, { idleTtl, capacity })` (proposal N-C09-04, reused)',
    anchor: 'not-yet-covered',
    source: 'C10:2196',
  }),
  Object.freeze({
    module: 'RcRef',
    disposition: 'new-in-be',
    target:
      '`@better-effect/wire` `lazy()` handle with `lease()` / `invalidate()` / `refresh()` (proposal N-C09-05, reused)',
    anchor: 'not-yet-covered',
    source: 'C10:2239',
  }),
]);
