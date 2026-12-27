import type { CatalogueRow } from '../../catalogue/row-types.ts';
import { defineRow } from '../../internal/define-row.ts';

export const row: CatalogueRow = Object.freeze(
  defineRow({
    id: 'max-wrapper-depth',
    kind: 'enforce',
    goal: 'Wrappers nest at most two deep (QG-11)',
    severity: 'error',
    needs: 'syntax-subset',
    fix: 'suggestion',
    engine: 'L1',
    presets: ['recommended', 'strict', 'migrate-from-effect'],
    host: ['oxlint'],
    messages: {
      wrapperTooDeep: {
        what: 'Wrappers are nested {{depth}} deep, more than the limit of {{max}}',
        fix: 'name the inner step as a `const`, then wrap that `const`',
      },
      extractInner: {
        what: 'The inner wrappers can be a constant of their own',
        fix: 'move them into `const {{name}}` and wrap that constant',
      },
    },
    status: 'built',
    docRow: 'lint-and-tooling-plan §3',
  }),
);
