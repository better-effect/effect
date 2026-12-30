import type { CatalogueRow } from '../../catalogue/row-types.ts';
import { defineRow } from '../../internal/define-row.ts';

export const row: CatalogueRow = Object.freeze(
  defineRow({
    id: 'no-error-reporting-fields',
    kind: 'enforce',
    severity: 'warn',
    needs: 'syntax',
    fix: 'none',
    engine: 'L1',
    presets: ['recommended', 'strict', 'migrate-from-effect'],
    host: ['oxlint'],
    status: 'built',
    goal: 'Errors carry no reporting policy (DL-135)',
    messages: {
      reportingField: {
        what: 'This error class carries the reporting field `{{field}}`, but how an error is reported is decided at the edge, not on the error',
        fix: 'remove the field and add the error to the `exitCode` map of process-main, kept complete with `satisfies`',
      },
    },
    docRow: 'D1 DL-135',
  }),
);
