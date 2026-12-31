import type { CatalogueRow } from '../../catalogue/row-types.ts';
import { defineRow } from '../../internal/define-row.ts';
import { PRESET_FREE_ROW } from '../../kit/preset-free-row.ts';

export const row: CatalogueRow = Object.freeze(
  defineRow({
    id: 'no-ok-flag-union',
    severity: 'warn',
    ...PRESET_FREE_ROW,
    goal: 'A result is the `Result` of core, never a local union on an `ok` flag (DL-62)',
    messages: {
      okFlagUnion: {
        what: 'The type `{{name}}` is a local result type on an `ok` flag, so a failure, a defect and an abort all read as `ok: false`, and plain data is told apart by `kind`, not `ok`',
        fix: 'use `Result` from `@better-effect/core`',
      },
    },
    docRow: 'D1 DL-62 and #2702',
  }),
);
