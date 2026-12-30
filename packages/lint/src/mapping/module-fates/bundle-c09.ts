import type { ModuleFate } from '../entry-types.ts';

export const BUNDLE_C09_FATES: readonly ModuleFate[] = Object.freeze([
  Object.freeze({
    module: 'ErrorReporter',
    disposition: 'not-needed',
    target:
      "no reporter registry; defects reach the platform's own handlers, failures are recorded on spans by `@better-effect/otel`",
    anchor: 'not-yet-covered',
    source: 'C09:11',
  }),
  Object.freeze({
    module: 'ExecutionPlan',
    disposition: 'new-in-be',
    target: '`@better-effect/schedule` `fallback(makeOp, steps)` (proposal N-C09-01)',
    anchor: 'not-yet-covered',
    source: 'C09:70',
  }),
  Object.freeze({
    module: 'Exit',
    disposition: 'not-needed',
    target:
      '`Result<A, E>` from `run`, and the four-way outcome of `settle` in `@better-effect/core`',
    anchor: 'running',
    source: 'C09:123',
  }),
  Object.freeze({
    module: 'Fiber',
    disposition: 'not-needed',
    target: '`scope` / `spawn` in `@better-effect/core` (no fibers: DL-01)',
    anchor: 'concurrency',
    source: 'C09:213',
  }),
  Object.freeze({
    module: 'FiberHandle',
    disposition: 'new-in-be',
    target: '`@better-effect/sync` `taskSlot(s)` (proposal N-C09-02)',
    anchor: 'not-yet-covered',
    source: 'C09:267',
  }),
  Object.freeze({
    module: 'FiberMap',
    disposition: 'new-in-be',
    target: '`@better-effect/sync` `taskMap(s)` (proposal N-C09-02)',
    anchor: 'not-yet-covered',
    source: 'C09:319',
  }),
  Object.freeze({
    module: 'FiberSet',
    disposition: 'core',
    target: '`scope(async (s) => { s.spawn(op) })` in `@better-effect/core`',
    anchor: 'not-yet-covered',
    source: 'C09:375',
  }),
  Object.freeze({
    module: 'FileSystem',
    disposition: 'platform',
    target:
      '`node:fs/promises` (Node, Bun, Deno) lifted with an inline `airlock`; a narrow port type in your deps where tests need a fake',
    anchor: 'not-yet-covered',
    source: 'C09:429',
  }),
  Object.freeze({
    module: 'Filter',
    disposition: 'not-needed',
    target: 'TypeScript type guards, `x.name` checks and `recover` in `@better-effect/core`',
    anchor: 'not-yet-covered',
    source: 'C09:503',
  }),
  Object.freeze({
    module: 'Formatter',
    disposition: 'platform',
    target: '`util.inspect`, `JSON.stringify`, `String()`, `Date.prototype.toISOString`',
    anchor: 'not-yet-covered',
    source: 'C09:601',
  }),
  Object.freeze({
    module: 'Function',
    disposition: 'not-needed',
    target: 'plain function calls, arrow functions and TypeScript operators',
    anchor: 'imports',
    source: 'C09:643',
  }),
  Object.freeze({
    module: 'Glob',
    disposition: 'platform',
    target:
      '`path.matchesGlob` and `fs.glob` in Node; a glob-matching library where the runtime has none',
    anchor: 'not-yet-covered',
    source: 'C09:732',
  }),
  Object.freeze({
    module: 'Graph',
    disposition: 'out-of-scope',
    target:
      '`@dagrejs/graphlib`, with a helper in `src/migrated/` for each algorithm that it lacks',
    anchor: 'not-yet-covered',
    source: 'C09:775',
  }),
  Object.freeze({
    module: 'HKT',
    disposition: 'not-needed',
    target: 'no HKT encoding (design stance; CC-09 limits conditional-type depth to 2)',
    anchor: 'not-yet-covered',
    source: 'C09:1085',
  }),
  Object.freeze({
    module: 'Hash',
    disposition: 'not-needed',
    target: 'no structural hashing; `Map`/`Set` with primitive keys or a key function',
    anchor: 'not-yet-covered',
    source: 'C09:1126',
  }),
  Object.freeze({
    module: 'HashMap',
    disposition: 'platform',
    target:
      '`Map` (copy with `new Map(m)` when an update must not be shared), iterator helpers on `entries()`',
    anchor: 'not-yet-covered',
    source: 'C09:1189',
  }),
  Object.freeze({
    module: 'HashRing',
    disposition: 'out-of-scope',
    target: 'a consistent-hash ring generated into the project (F3)',
    anchor: 'not-yet-covered',
    source: 'C09:1309',
  }),
  Object.freeze({
    module: 'HashSet',
    disposition: 'platform',
    target:
      '`Set` with the ES2025 set methods (`union`, `intersection`, `difference`, `isSubsetOf`) and iterator helpers',
    anchor: 'not-yet-covered',
    source: 'C09:1363',
  }),
  Object.freeze({
    module: 'IgnoreFile',
    disposition: 'out-of-scope',
    target: '`ignore`',
    anchor: 'not-yet-covered',
    source: 'C09:1436',
  }),
  Object.freeze({
    module: 'Inspectable',
    disposition: 'platform',
    target:
      "`toJSON()`, `toString()` and `Symbol.for('nodejs.util.inspect.custom')` implemented directly where wanted",
    anchor: 'not-yet-covered',
    source: 'C09:1477',
  }),
  Object.freeze({
    module: 'Iterable',
    disposition: 'platform',
    target:
      'ES2025 iterator helpers (`Iterator.from(x).map/filter/take/drop/flatMap/some/every/find/reduce/forEach/toArray`), `Iterator.concat`, and short generator functi…',
    anchor: 'not-yet-covered',
    source: 'C09:1528',
  }),
  Object.freeze({
    module: 'JsonPatch',
    disposition: 'standard',
    target: 'RFC 6902 JSON Patch through a JSON Patch library chosen by the application',
    anchor: 'not-yet-covered',
    source: 'C09:1665',
  }),
  Object.freeze({
    module: 'JsonPointer',
    disposition: 'standard',
    target:
      "RFC 6901 JSON Pointer; two `replaceAll` calls or the JSON Patch / JSON Schema library's pointer helper",
    anchor: 'not-yet-covered',
    source: 'C09:1708',
  }),
  Object.freeze({
    module: 'JsonSchema',
    disposition: 'standard',
    target:
      'JSON Schema Draft 2020-12 emitted by the Standard Schema validator; dialect conversion is out of scope',
    anchor: 'not-yet-covered',
    source: 'C09:1755',
  }),
  Object.freeze({
    module: 'Latch',
    disposition: 'new-in-be',
    target: '`@better-effect/sync` `gate({ open })` (proposal N-C09-03)',
    anchor: 'not-yet-covered',
    source: 'C09:1841',
  }),
  Object.freeze({
    module: 'Layer',
    disposition: 'package',
    target:
      'one `wire` call of `@better-effect/wire` with a factory for each service: `wire({ name: (deps) => service })`',
    anchor: 'services-wire',
    source: 'C09:1884',
  }),
  Object.freeze({
    module: 'LayerMap',
    disposition: 'new-in-be',
    target:
      '`@better-effect/wire` `resourceMap((key) => wire({…}), { idleTtl, capacity })` (proposal N-C09-04)',
    anchor: 'not-yet-covered',
    source: 'C09:2009',
  }),
  Object.freeze({
    module: 'LayerRef',
    disposition: 'new-in-be',
    target:
      '`@better-effect/wire` `lazy()` handle with `refresh()` and `invalidate()` (proposal N-C09-05)',
    anchor: 'not-yet-covered',
    source: 'C09:2049',
  }),
  Object.freeze({
    module: 'Logger',
    disposition: 'standard',
    target:
      "no own logger: the application's logger as a declared dep, or OpenTelemetry Logs (CC-07)",
    anchor: 'logging',
    source: 'C09:2085',
  }),
  Object.freeze({
    module: 'index',
    disposition: 'not-needed',
    target:
      'no namespace barrel; each `@better-effect/*` package exposes per-function entry points (C-06)',
    anchor: 'not-yet-covered',
    source: 'C09:2182',
  }),
]);
