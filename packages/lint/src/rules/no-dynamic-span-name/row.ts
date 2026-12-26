import type { CatalogueRow } from '../../catalogue/row-types.ts';
import { defineRow } from '../../internal/define-row.ts';

export const row: CatalogueRow = Object.freeze(
  defineRow({
    id: 'no-dynamic-span-name',
    kind: 'enforce',
    goal: 'Span names have low cardinality (QG-02)',
    severity: 'warn',
    needs: 'syntax',
    fix: 'none',
    engine: 'L1',
    presets: ['strict'],
    host: ['oxlint'],
    messages: {
      dynamicSpanName: {
        what: 'A span name is built at run time, so cardinality explodes in the tracing backend',
        fix: 'use a literal name and put ids in `attributes`',
      },
    },
    status: 'built',
    docRow: 'lint-and-tooling-plan §3',
  }),
);
