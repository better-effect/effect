import type { CatalogueRow } from '../../catalogue/row-types.ts';
import { defineRow } from '../../internal/define-row.ts';

export const row: CatalogueRow = Object.freeze(
  defineRow({
    id: 'no-duration-string',
    kind: 'enforce',
    goal: 'Durations are numbers of milliseconds (CK-05, MR-04)',
    severity: 'error',
    needs: 'syntax',
    fix: 'fix',
    engine: 'L1',
    presets: ['recommended', 'strict', 'migrate-from-effect'],
    host: ['oxlint'],
    messages: {
      durationString: {
        what: 'A duration is written as a string such as `"5 seconds"`, but durations are plain milliseconds',
        fix: 'Write the number of milliseconds, for example `5_000`',
      },
    },
    status: 'built',
    docRow: 'REPLAN-tooling §3.3 (CK-05)',
  }),
);
