import type { CatalogueRow } from '../../catalogue/row-types.ts';
import { defineRow } from '../../internal/define-row.ts';

export const row: CatalogueRow = Object.freeze(
  defineRow({
    id: 'bound-hard-deadlines',
    kind: 'enforce',
    goal: 'Hard-deadline edges cannot hang (G3)',
    severity: 'error',
    needs: 'syntax',
    fix: 'suggestion',
    engine: 'L1',
    presets: ['recommended', 'strict', 'migrate-from-effect'],
    host: ['oxlint'],
    messages: {
      missingAbandonAfter: {
        what: 'A hard-deadline edge opens a scope without a bounded wait, so third-party code that ignores the signal can hang it',
        fix: 'Pass `{ abandonAfter: <ms> }` as the last argument, as the recipe does',
      },
      addAbandonAfter: {
        what: 'Bound the wait of this scope',
        fix: 'Add `abandonAfter` with the suggested milliseconds to the scope options',
      },
    },
    status: 'built',
    renamedFrom: 'require-abandon-after',
    docRow: 'lint-and-tooling-plan §3',
  }),
);
