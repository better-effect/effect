import type { CatalogueRow } from '../../catalogue/row-types.ts';
import { defineRow } from '../../internal/define-row.ts';

export const row: CatalogueRow = Object.freeze(
  defineRow({
    id: 'no-effect-import',
    kind: 'enforce',
    goal: 'Migration is done when no Effect import remains (QG-03)',
    severity: 'error',
    needs: 'syntax',
    fix: 'none',
    engine: 'L1',
    presets: ['migrate-from-effect'],
    host: ['oxlint'],
    messages: {
      effectImport: {
        what: 'This file still imports Effect (`effect`, `@effect/*`)',
        fix: 'Run `better-effect upgrade`',
      },
    },
    status: 'built',
    docRow: 'lint-and-tooling-plan §3',
  }),
);
