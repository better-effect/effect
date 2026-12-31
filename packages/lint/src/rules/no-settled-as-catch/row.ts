import type { CatalogueRow } from '../../catalogue/row-types.ts';
import { defineRow } from '../../internal/define-row.ts';

export const row: CatalogueRow = Object.freeze(
  defineRow({
    id: 'no-settled-as-catch',
    kind: 'enforce',
    severity: 'error',
    needs: 'syntax',
    goal: '`Promise.allSettled` collects several results; it never stands in for a `catch` around one call (#2703)',
    fix: 'none',
    engine: 'l1',
    presets: [],
    docRow: '#2703',
    host: ['oxlint'],
    status: 'built',
    messages: {
      settledAsCatch: {
        what: '`Promise.allSettled` with one item is a hidden `catch`: it folds bugs and aborts into the same rejected result as an expected failure',
        fix: 'put the call in an `airlock` in `src/airlocks/`, start the op that it returns with `run`, and read the `kind` of the result',
      },
      settledCallInOp: {
        what: '`Promise.allSettled` with one item in an op body is a hidden `catch`: it folds bugs and aborts into the same rejected result as an expected failure',
        fix: 'put the call in an `airlock` in `src/airlocks/`, await `use(settle(load))` with `load` as the op that it returns, and read the `kind` of the result',
      },
      settledInAirlock: {
        what: '`Promise.allSettled` with one item in an `airlock` callback hides the error: `classify` never sees it, and no retry starts',
        fix: 'await the call itself in the callback of the `airlock`, and map its error in the `classify` option',
      },
      settledUse: {
        what: '`Promise.allSettled` around one `use` call is a hidden `catch`: it folds bugs and aborts into the same rejected result as an expected failure',
        fix: 'wrap the op in `settle`, as in `await use(settle(load))`, and read the `kind` of the result',
      },
      settledRun: {
        what: '`Promise.allSettled` around one `run` call hides its result: `run` already resolves to a result for a failure, an abort and a defect',
        fix: 'await the `run` call itself and read the `kind` of its result',
      },
      settledSyncCall: {
        what: '`Promise.allSettled` around a `new Promise` that only resolves with a synchronous call is a hidden `catch`',
        fix: 'call `settleSync` with a function that makes the call, as in `settleSync(() => JSON.parse(text))`, and read the `kind` of the result',
      },
    },
  }),
);
