import type { CatalogueRow } from '../../catalogue/row-types.ts';
import { defineRow } from '../../internal/define-row.ts';

export const row: CatalogueRow = Object.freeze(
  defineRow({
    id: 'no-catch-all-in-op',
    kind: 'enforce',
    goal: 'Defects stay defects (G6)',
    severity: 'error',
    needs: 'syntax-subset',
    fix: 'suggestion',
    engine: 'L1',
    presets: ['recommended', 'strict', 'migrate-from-effect'],
    host: ['oxlint'],
    messages: {
      catchAllToFailure: {
        what: 'A bare `catch` turns every error, including defects, into a typed failure',
        fix: 'use `recover` and list the error names you handle; let defects pass through',
      },
      narrowByName: {
        what: 'This catch handles every error',
        fix: 'add a check on `name` and rethrow the rest',
      },
    },
    status: 'built',
    docRow: 'lint-and-tooling-plan §3.2 #40',
  }),
);
