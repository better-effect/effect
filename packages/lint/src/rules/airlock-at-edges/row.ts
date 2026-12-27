import type { CatalogueRow } from '../../catalogue/row-types.ts';
import { defineRow } from '../../internal/define-row.ts';

export const row: CatalogueRow = Object.freeze(
  defineRow({
    id: 'airlock-at-edges',
    kind: 'enforce',
    goal: '`airlock` and `airlockSync` are called only in a border folder (`airlocks/**`) or the kernel (DL-196, DL-278)',
    severity: 'error',
    needs: 'syntax',
    fix: 'none',
    engine: 'L1',
    presets: ['strict'],
    host: ['oxlint'],
    messages: {
      airlockOutsideEdge: {
        what: '`airlock(...)` or `airlockSync(...)` is called outside the border folders (`{{borders}}`), so throwing third-party code is turned into typed failures in the wrong place',
        fix: 'move the call into a file under `{{borders}}`, export the function that holds the call from there and import it where it is used',
      },
      borderConfigUnreadable: {
        what: '`airlock(...)` or `airlockSync(...)` cannot be judged here: the border folder of this project is unknown because `{{config}}` {{reason}}',
        fix: 'make `{{config}}` valid JSON; comments are allowed in it',
      },
    },
    status: 'built',
    docRow: 'D1 DL-196',
  }),
);
