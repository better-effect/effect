import type { CatalogueRow } from '../../catalogue/row-types.ts';
import { defineRow } from '../../internal/define-row.ts';

export const row: CatalogueRow = Object.freeze(
  defineRow({
    id: 'no-generic-airlock',
    kind: 'enforce',
    severity: 'error',
    needs: 'syntax-subset',
    fix: 'none',
    engine: 'L1',
    presets: [],
    host: ['oxlint'],
    status: 'built',
    goal: 'An airlock wraps one named library call, not any callback of its caller',
    messages: {
      genericAirlock: {
        what: 'The exported function `{{fn}}` runs its parameter `{{callback}}` through an airlock, so the library call stays in the caller and the border checks nothing',
        fix: 'wrap the library call itself in the airlock; use `settleSync` / `settle` in a caller that must run any callback',
      },
    },
    docRow: '#2700',
  }),
);
