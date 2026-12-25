import type { CatalogueRow } from '../../catalogue/row-types.ts';
import { defineRow } from '../../internal/define-row.ts';
import { MIXED_SOURCES_ROW } from '../../kit/mixed-sources-row.ts';

export const row: CatalogueRow = Object.freeze(
  defineRow({
    id: 'no-mixed-breakers',
    ...MIXED_SOURCES_ROW,
    goal: 'A package uses one circuit breaker (QG-11, QG-15, DL-73)',
    messages: {
      mixedBreakers: {
        what: 'This package imports the breaker of `{{found}}` and also the breaker of `{{other}}` at {{where}}, so two breakers can trip on the same calls with different rules',
        fix: 'remove the import of `{{found}}` and wrap these calls with the breaker of `{{other}}`, so the package keeps one breaker',
      },
    },
    docRow: 'lint-and-tooling-plan §3.2d #62',
  }),
);
