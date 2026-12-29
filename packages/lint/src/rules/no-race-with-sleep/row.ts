import type { CatalogueRow } from '../../catalogue/row-types.ts';
import { defineRow } from '../../internal/define-row.ts';

export const row: CatalogueRow = Object.freeze(
  defineRow({
    id: 'no-race-with-sleep',
    kind: 'enforce',
    severity: 'warn',
    needs: 'syntax',
    fix: 'none',
    engine: 'L1',
    presets: ['strict'],
    host: ['oxlint'],
    status: 'built',
    goal: 'A race against an op that only sleeps is written as `timeout` (DL-465)',
    messages: {
      raceWithSleep: {
        what: '`{{race}}` is a hand-written timeout, so callers never see a `TimeoutLimitError`',
        fix: "Replace `{{race}}` with `{{replacement}}`. Add `TimeoutLimitError` to the op's `errors`",
      },
      raceWithUnnamedDelay: {
        what: '`{{race}}` is a hand-written timeout, so callers never see a `TimeoutLimitError`',
        fix: "Replace `{{race}}` with `{{replacement}}`, with the same delay in place of `…`. Add `TimeoutLimitError` to the op's `errors`",
      },
    },
    docRow: 'D1 DL-465 and #2900',
  }),
);
