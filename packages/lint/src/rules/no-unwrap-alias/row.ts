import type { CatalogueRow } from '../../catalogue/row-types.ts';
import { defineRow } from '../../internal/define-row.ts';

export const row: CatalogueRow = Object.freeze(
  defineRow({
    id: 'no-unwrap-alias',
    kind: 'enforce',
    severity: 'error',
    needs: 'syntax-subset',
    fix: 'none',
    engine: 'L1',
    presets: ['recommended', 'strict', 'migrate-from-effect'],
    host: ['oxlint'],
    status: 'built',
    goal: '`unwrap` keeps its name, so `unwrap-at-edges` sees every call of it (#2699)',
    messages: {
      unwrapAlias: {
        what: '`unwrap` is exported under the name `{{name}}`, so a call of `{{name}}` in another file throws the typed failure and `unwrap-at-edges` does not see it',
        fix: 'delete the export `{{name}}` and call `unwrap` from `@better-effect/core` in a border file',
      },
    },
    docRow: '#2699 and #4408',
  }),
);
