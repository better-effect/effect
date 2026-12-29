import type { CatalogueRow } from '../../row-types.ts';
import { plan } from '../factory.ts';

export const BOUNDARY_ROWS: readonly CatalogueRow[] = Object.freeze([
  Object.freeze(
    plan({
      id: 'no-magic-option-values',
      goal: 'Tunable numbers passed to our functions are named constants (CC-15, DL-122)',
      severity: 'warn',
      needs: 'syntax',
      fix: 'none',
      letter: 'flag',
      docRow: 'lint-and-tooling-plan §3.2 #65',
      messages: {
        magicOptionValue: [
          'The option `{{name}}` is set to an inline number, so nobody can find or tune it in one place',
          'move the number into a named `const` next to the use and pass the `const`; 0 and 1 may stay inline',
        ],
        magicTimeout: [
          'The deadline of `timeout` is an inline number, so nobody can find or tune it in one place',
          'move the number into a named `const` next to the use and pass the `const`; 0 and 1 may stay inline',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'kernel-boundary',
      goal: 'Raw catch, promise callbacks, hand-made promises, the cancellation graph and host schedulers are used only in `@better-effect/kernel` (DL-191)',
      severity: 'error',
      needs: 'syntax',
      fix: 'none',
      letter: 'flag',
      docRow: 'D1 DL-191',
      messages: {
        rawCatch: [
          'a `catch` clause is raw control flow that only `@better-effect/kernel` may use (DL-191 reason a)',
          'read the outcome with `settle`',
        ],
        rawCatchSync: [
          'a `catch` clause around a synchronous call is raw control flow that only `@better-effect/kernel` may use (DL-191 reason a)',
          'move the call into a file under `airlocks/`, wrap it there in `airlockSync(call, toFailure)`, and rethrow through `panic()`, never with `throw`. Guide: https://better-effect.dev/api/core/airlockSync',
        ],
        promiseCatch: [
          '`.{{name}}(handler)` installs a raw rejection handler, which only `@better-effect/kernel` may do (DL-191 reason e)',
          'remove the handler, pass the call that returns the promise to `airlock` in `src/airlocks/`, and map its error in the `classify` option',
        ],
        cancellationController: [
          '`{{name}}` builds the cancellation graph, which only `@better-effect/kernel` may do (DL-191 reason b)',
          'call `cancellation()` from `@better-effect/kernel/internal` and pass its `signal` to the work',
        ],
        cancellationGraph: [
          '`{{name}}` builds the cancellation graph, which only `@better-effect/kernel` may do (DL-191 reason b)',
          'use `ctx.signal` from the op context',
        ],
        cancellationTimeout: [
          '`{{name}}` builds the cancellation graph, which only `@better-effect/kernel` may do (DL-191 reason b)',
          'use `timeout` from `@better-effect/core` to bound the work',
        ],
        hostScheduler: [
          '`{{name}}` uses a host scheduler, which only `@better-effect/kernel` may do (DL-191 reason c)',
          'use `ctx.sleep` so that the clock can be replaced in tests',
        ],
        hostYield: [
          '`{{name}}` uses a host scheduler, which only `@better-effect/kernel` may do (DL-191 reason c)',
          'use `yieldNow` from `@better-effect/core`',
        ],
        promiseConstructor: [
          '`{{name}}` makes a raw promise, which only `@better-effect/kernel` may do (DL-191)',
          'take `promise`, `resolve` and `reject` from `Promise.withResolvers()`',
        ],
        promiseThen: [
          '`.{{name}}(callback)` chains a raw promise callback, which only `@better-effect/kernel` may do (DL-191)',
          'move the callback into an `async` function that awaits the promise, and call that function in place of the chain',
        ],
        promiseFinally: [
          '`.{{name}}(callback)` chains a raw promise callback, which only `@better-effect/kernel` may do (DL-191)',
          'move the callback into the `finally` block of an `async` function that awaits the promise in its `try` block, and call that function in place of the chain',
        ],
        abortListener: [
          '`{{name}}` on an abort signal is raw cancellation code, which only `@better-effect/kernel` may hold (DL-191 reason b)',
          'pass `signal` in the options of the call that waits, so that the call ends on abort',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-raw-throw',
      goal: 'Only the kernel function `panic` throws; every other throw calls it (#2593)',
      severity: 'error',
      needs: 'syntax',
      fix: 'none',
      letter: 'flag',
      docRow: '#2593',
      messages: {
        rawThrow: [
          'a `throw` statement is banned: `panic` is the one place that throws, so every throw is easy to find',
          'return the failure with `fail` in an op',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-weakmap-side-table',
      goal: 'Data a module attaches to objects lives under a `Symbol.for` property, not in a module-level side table (DL-226)',
      severity: 'error',
      needs: 'syntax',
      fix: 'none',
      letter: 'flag',
      docRow: 'D1 DL-226',
      messages: {
        sideTable: [
          'a module-level `new {{name}}` is a side table: it is module state, and a second copy of the package or another realm does not share it (DL-226)',
          "put the data in a non-enumerable, non-writable property keyed by `Symbol.for('@better-effect/<pkg>/<name>')`, copying a frozen object first",
        ],
        disableWithoutDecision: [
          'this directive turns `no-weakmap-side-table` off without an owner decision id',
          'add after `--` the `DL-<n>` decision that needs the value to stay invisible',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'airlock-at-edges',
      goal: '`airlock` and `airlockSync` are called only in a border folder (`airlocks/**`) or the kernel (DL-196, DL-278)',
      severity: 'error',
      needs: 'syntax',
      fix: 'none',
      letter: 'S',
      docRow: 'D1 DL-196',
      messages: {
        airlockOutsideEdge: [
          '`airlock(...)` or `airlockSync(...)` is called outside the border folders (`{{borders}}`), so throwing third-party code is turned into typed failures in the wrong place',
          'move the call into a file under `{{borders}}`, export the function that holds the call from there and import it where it is used',
        ],
        borderConfigUnreadable: [
          '`airlock(...)` or `airlockSync(...)` cannot be judged here: the border folder of this project is unknown because `{{config}}` {{reason}}',
          'make `{{config}}` valid JSON; comments are allowed in it',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-wire-deps',
      goal: 'A wire() result is the op, so a read of .deps is removed (DL-221)',
      severity: 'error',
      needs: 'syntax-subset',
      fix: 'fix',
      letter: 'M',
      docRow: 'D1 DL-221',
      messages: {
        wireDepsRun: [
          'The wiring is the op, so a `wire()` result has no `.deps` (DL-221)',
          'Replace `run(app.deps)` with `run(app)`',
        ],
        wireDepsUse: [
          'The wiring is the op, so a `wire()` result has no `.deps` (DL-221)',
          'Replace `use(app.deps)` with `use(app)`',
        ],
        wireDepsRead: [
          'The wiring is the op, so a `wire()` result has no `.deps` (DL-221)',
          'Replace `app.deps` with `app`',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'race-semantics',
      goal: 'Every `race` is confirmed as first-to-settle (⚑ LB-01, DV-11)',
      severity: 'warn',
      needs: 'syntax-subset',
      fix: 'none',
      letter: 'M',
      docRow: 'lint-and-tooling-plan §3.2b P2',
      messages: {
        raceSemantics: [
          '`race` here means the first to settle; in code that came from Effect it meant the first to succeed',
          'Use `any` for the first success; keep `race` only where the first to settle is meant',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'unwrap-at-edges',
      goal: '`unwrap` is for edges, never inside an op (⚑ LB-02, DL-62); with `anywhere`, only a border folder or the kernel calls it (DL-196)',
      severity: 'error',
      needs: 'syntax-subset',
      fix: 'suggestion',
      letter: 'R',
      docRow: 'lint-and-tooling-plan §3.2c #57',
      messages: {
        unwrapInOp: [
          '`unwrap(...)` is called inside an op body; it throws the failure, and a throw inside an op is a defect, so the typed failure is lost',
          'write `await use(sub)` inside an op; keep `unwrap(await run(op, deps, { signal }))` for edges: a route handler, a fetch function, a script main function, a test',
        ],
        unwrapInAirlock: [
          '`unwrap(...)` is called inside the callback of `{{door}}`; it throws the failure, and `{{door}}` takes each throw as an error of the wrapped call, so the typed failure is lost',
          'check `result.kind` outside the callback of `{{door}}`, where the failure keeps its type, and keep only the third-party call inside it',
        ],
        unwrapOutsideEdge: [
          '`unwrap(...)` is called outside the border folders (`{{borders}}`), so a typed failure becomes a throw away from the border',
          'move the call into a file under `{{borders}}` and export that function from there',
        ],
        borderConfigUnreadable: [
          '`unwrap(...)` cannot be judged here: the border folder of this project is unknown because `{{config}}` {{reason}}',
          'make `{{config}}` valid JSON; comments are allowed in it',
        ],
        useUse: [
          'This `unwrap` wraps `await run(...)` inside an op',
          'write `await use(sub)` instead',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-renamed-api',
      goal: 'A public name that core has renamed is rewritten to its new name (DL-123)',
      severity: 'error',
      needs: 'syntax',
      fix: 'fix',
      letter: 'R',
      messages: {
        renamedApi: ['`{{from}}` is the old name of `{{to}}`', 'Write `{{to}}`'],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-underscore-tag',
      goal: 'The `name` field, not `_tag`, tells errors apart (⚑ LB-02, DL-58)',
      severity: 'error',
      needs: 'syntax',
      fix: 'fix',
      letter: 'R',
      docRow: 'lint-and-tooling-plan §3.2c #58',
      messages: {
        underscoreTag: [
          'A `_tag` field is declared on an error class or read from an error, but errors here are told apart by the platform `name` field',
          "declare the class with `class NotFound extends NamedError('NotFound')<{ id: string }> {}`, compare `e.name === 'NotFound'`, and key `recover` by `name`",
        ],
        useName: ['This reads `_tag`', 'read `name` instead'],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-redundant-span',
      renamedFrom: 'no-traced-single-op',
      goal: 'A named op is traced once, by its own span (DL-68, DL-232)',
      severity: 'warn',
      needs: 'syntax',
      fix: 'fix',
      letter: 'R',
      docRow: 'lint-and-tooling-plan §3.2d #61',
      messages: {
        redundantSpan: [
          '`withSpan` wraps one named op, which already makes its own span, so the trace shows the same work twice',
          'remove `withSpan`; the op name already gives you a span',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'no-unused-deps',
      goal: 'An op declares only the deps its body reads (G2, G8 EA-07)',
      severity: 'warn',
      needs: 'syntax-subset',
      fix: 'suggestion',
      letter: 'R',
      docRow: 'lint-and-tooling-plan §3.2c #59',
      messages: {
        unusedDep: [
          'The spec of this op declares a dep that its body never reads, so every caller has to provide something the op does not use',
          'remove the dep from the `deps` of the spec',
        ],
      },
      status: 'built',
    }),
  ),
]);
