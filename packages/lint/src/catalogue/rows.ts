import type { CatalogueRow } from './row-types.ts';
import { BORROWED_ENFORCE_ROWS } from './rows/enforce/borrowed.ts';
import { BOUNDARY_ROWS } from './rows/enforce/boundaries.ts';
import { FAILURE_AND_DOC_ROWS } from './rows/enforce/failures-and-docs.ts';
import { OP_AND_IMPORT_ROWS } from './rows/enforce/ops-and-imports.ts';
import { OUTCOME_ROWS } from './rows/enforce/outcomes.ts';
import { RESOURCE_ROWS } from './rows/enforce/resources.ts';
import { plan } from './rows/factory.ts';
import { COMPOSITION_ROWS } from './rows/migrate/composition.ts';
import { RUNNING_ROWS } from './rows/migrate/running.ts';
import { SCHEMA_ROWS } from './rows/migrate/schema.ts';
import { SOURCE_FORM_ROWS } from './rows/migrate/source-forms.ts';
import { NAMING_ROWS } from './rows/naming.ts';
import { STRICT_TYPE_CHECKED_ROWS } from './rows/strict-type-checked/table.ts';

const ENFORCE_ROWS: readonly CatalogueRow[] = Object.freeze([
  Object.freeze(
    plan({
      id: 'no-throw-in-op',
      goal: 'A throw in an op body is returned with fail, or ended with unreachable; a panic of a declared failure is returned with fail (G1, DL-122)',
      severity: 'error',
      needs: 'syntax-subset',
      fix: 'suggestion',
      letter: 'R',
      renamedFrom: 'no-throw-failure',
      status: 'built',
      docRow: 'lint-and-tooling-plan §3.1 #6',
      messages: {
        throwInOp: [
          'A `throw` inside an op body turns an expected failure into a defect, so `recover` and `retryOnError` never see it',
          'Return it with `return fail(new X(...))` for an expected failure; for a branch that cannot happen call `unreachable()`',
        ],
        returnFail: [
          'The failure is thrown, not returned',
          'Return the failure with `return fail(...)`',
        ],
        returnFailAndDeclare: [
          'The failure is thrown, not returned, and its class is not among the errors the op declares',
          'Return it with `return fail(new X(...))` and add the class to the `errors` of the op spec',
        ],
        callUnreachable: [
          'A thrown `Error` marks a branch that cannot happen',
          'Call `return unreachable(...)` to end it as a defect on purpose',
        ],
        panicInOp: [
          'A `panic` of a failure that the op declares ends the run as a defect, so `recover` and `retryOnError` never see it',
          'Return it with `return ctx.fail(new X(...))`',
        ],
      },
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
]);

export const ALL_ROWS: readonly CatalogueRow[] = Object.freeze([
  ...RUNNING_ROWS,
  ...COMPOSITION_ROWS,
  ...SOURCE_FORM_ROWS,
  ...SCHEMA_ROWS,
  ...ENFORCE_ROWS,
  ...OUTCOME_ROWS,
  ...RESOURCE_ROWS,
  ...FAILURE_AND_DOC_ROWS,
  ...OP_AND_IMPORT_ROWS,
  ...BOUNDARY_ROWS,
  ...BORROWED_ENFORCE_ROWS,
  ...NAMING_ROWS,
  ...STRICT_TYPE_CHECKED_ROWS,
]);
