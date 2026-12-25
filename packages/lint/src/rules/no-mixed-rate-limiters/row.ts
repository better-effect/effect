import type { CatalogueRow } from '../../catalogue/row-types.ts';
import { defineRow } from '../../internal/define-row.ts';
import { MIXED_SOURCES_ROW } from '../../kit/mixed-sources-row.ts';

export const row: CatalogueRow = Object.freeze(
  defineRow({
    id: 'no-mixed-rate-limiters',
    ...MIXED_SOURCES_ROW,
    goal: 'A package uses one rate limiter (QG-11, QG-15, DL-81, DL-88)',
    messages: {
      mixedRateLimiters: {
        what: 'This package imports the rate limiter of `{{found}}` and also the rate limiter of `{{other}}` at {{where}}, so the same calls can be limited twice with different rules',
        fix: 'remove the import of `{{found}}` and limit these calls with the rate limiter of `{{other}}`, so the package keeps one rate limiter',
      },
    },
    docRow: 'lint-and-tooling-plan §3.2d #63',
  }),
);
