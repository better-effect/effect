import type { CatalogueRow } from '../../catalogue/row-types.ts';
import { defineRow } from '../../internal/define-row.ts';

export const row: CatalogueRow = Object.freeze(
  defineRow({
    id: 'kernel-boundary',
    kind: 'enforce',
    goal: 'Raw catch, promise callbacks, hand-made promises, the cancellation graph and host schedulers are used only in `@better-effect/kernel` (DL-191)',
    severity: 'error',
    needs: 'syntax',
    fix: 'none',
    engine: 'L1',
    presets: [],
    host: ['oxlint'],
    messages: {
      rawCatch: {
        what: 'a `catch` clause is raw control flow that only `@better-effect/kernel` may use (DL-191 reason a)',
        fix: 'read the outcome with `settle`',
      },
      rawCatchSync: {
        what: 'a `catch` clause around a synchronous call is raw control flow that only `@better-effect/kernel` may use (DL-191 reason a)',
        fix: 'move the call into a file under `airlocks/`, wrap it there in `airlockSync(call, toFailure)`, and rethrow through `panic()`, never with `throw`. Guide: https://better-effect.dev/api/core/airlockSync',
      },
      promiseCatch: {
        what: '`.{{name}}(handler)` installs a raw rejection handler, which only `@better-effect/kernel` may do (DL-191 reason e)',
        fix: 'remove the handler, pass the call that returns the promise to `airlock` in `src/airlocks/`, and map its error in the `classify` option',
      },
      cancellationController: {
        what: '`{{name}}` builds the cancellation graph, which only `@better-effect/kernel` may do (DL-191 reason b)',
        fix: 'call `cancellation()` from `@better-effect/kernel/internal` and pass its `signal` to the work',
      },
      cancellationGraph: {
        what: '`{{name}}` builds the cancellation graph, which only `@better-effect/kernel` may do (DL-191 reason b)',
        fix: 'use `ctx.signal` from the op context',
      },
      cancellationTimeout: {
        what: '`{{name}}` builds the cancellation graph, which only `@better-effect/kernel` may do (DL-191 reason b)',
        fix: 'use `timeout` from `@better-effect/core` to bound the work',
      },
      hostScheduler: {
        what: '`{{name}}` uses a host scheduler, which only `@better-effect/kernel` may do (DL-191 reason c)',
        fix: 'use `ctx.sleep` so that the clock can be replaced in tests',
      },
      hostYield: {
        what: '`{{name}}` uses a host scheduler, which only `@better-effect/kernel` may do (DL-191 reason c)',
        fix: 'use `yieldNow` from `@better-effect/core`',
      },
      promiseConstructor: {
        what: '`{{name}}` makes a raw promise, which only `@better-effect/kernel` may do (DL-191)',
        fix: 'take `promise`, `resolve` and `reject` from `Promise.withResolvers()`',
      },
      promiseThen: {
        what: '`.{{name}}(callback)` chains a raw promise callback, which only `@better-effect/kernel` may do (DL-191)',
        fix: 'move the callback into an `async` function that awaits the promise, and call that function in place of the chain',
      },
      promiseFinally: {
        what: '`.{{name}}(callback)` chains a raw promise callback, which only `@better-effect/kernel` may do (DL-191)',
        fix: 'move the callback into the `finally` block of an `async` function that awaits the promise in its `try` block, and call that function in place of the chain',
      },
      abortListener: {
        what: '`{{name}}` on an abort signal is raw cancellation code, which only `@better-effect/kernel` may hold (DL-191 reason b)',
        fix: 'pass `signal` in the options of the call that waits, so that the call ends on abort',
      },
    },
    status: 'built',
    docRow: 'D1 DL-191',
  }),
);
