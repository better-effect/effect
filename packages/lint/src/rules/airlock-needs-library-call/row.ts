import type { CatalogueRow } from '../../catalogue/row-types.ts';
import { defineRow } from '../../internal/define-row.ts';

export const row: CatalogueRow = Object.freeze(
  defineRow({
    id: 'airlock-needs-library-call',
    kind: 'enforce',
    severity: 'error',
    needs: 'syntax',
    fix: 'none',
    engine: 'L1',
    presets: [],
    host: ['oxlint'],
    status: 'built',
    goal: 'A file in a border folder (`airlocks/**`) wraps a library or platform call, or holds an out door, a call of `unwrap` (DL-196)',
    messages: {
      noLibraryCall: {
        what: 'This file is in a border folder (`{{borders}}`) but wraps no library or platform call and has no out door (`unwrap(...)`), so it only uses the privileges of the folder',
        fix: 'move the code out of `{{borders}}` into the module that uses it; a border file imports a library, and a platform call such as `JSON.parse` and an out door that calls `unwrap(...)` also count',
      },
    },
    docRow: 'D1 DL-196 and #2698',
  }),
);
