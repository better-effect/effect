import type { CatalogueRow } from '../../catalogue/row-types.ts';
import { defineRow } from '../../internal/define-row.ts';

export const row: CatalogueRow = Object.freeze(
  defineRow({
    id: 'no-manual-cause',
    kind: 'enforce',
    severity: 'error',
    needs: 'syntax',
    fix: 'fix',
    engine: 'l1',
    presets: ['strict'],
    host: ['oxlint'],
    status: 'built',
    goal: 'The one value behind a failed `Result` is read with `causeOf` (#2727 Q1)',
    messages: {
      manualCause: {
        what: 'This code reads the cause of `{{result}}` by hand, so a new failed `Result` kind can be missed',
        fix: 'call `causeOf({{result}})` from `@better-effect/core`',
      },
    },
    docRow: '#2705 and #2727',
  }),
);
