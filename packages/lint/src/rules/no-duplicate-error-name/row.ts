import type { CatalogueRow } from '../../catalogue/row-types.ts';
import { defineRow } from '../../internal/define-row.ts';

export const row: CatalogueRow = Object.freeze(
  defineRow({
    id: 'no-duplicate-error-name',
    kind: 'enforce',
    goal: 'Failure tags identify one class and never reuse a platform error name (G1, DL-144)',
    severity: 'error',
    needs: 'syntax',
    fix: 'none',
    engine: 'L1+L3',
    presets: ['recommended', 'strict', 'migrate-from-effect'],
    host: ['oxlint'],
    messages: {
      duplicateTag: {
        what: 'Two failure classes carry the same `name` string, so they merge in `recover` and on the wire',
        fix: 'rename one class; the `name` equals the class name',
      },
    },
    status: 'built',
    renamedFrom: 'unique-tag',
    docRow: 'lint-and-tooling-plan §3.1 #4',
  }),
);
