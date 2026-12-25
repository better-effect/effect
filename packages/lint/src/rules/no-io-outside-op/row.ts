import type { CatalogueRow } from '../../catalogue/row-types.ts';
import { defineRow } from '../../internal/define-row.ts';

export const row: CatalogueRow = Object.freeze(
  defineRow({
    id: 'no-io-outside-op',
    kind: 'enforce',
    severity: 'error',
    needs: 'syntax',
    fix: 'none',
    engine: 'L1',
    presets: [],
    host: ['oxlint'],
    status: 'built',
    goal: 'A function that does I/O is an op, started by `run` (DL-484)',
    messages: {
      ioOutsideOp: {
        what: 'The function `{{fn}}` does I/O outside an op, so no cancellation, timeout or retry can reach `{{call}}`',
        fix: "make `{{fn}}` an op: `op('<name>')(async ({ signal }) => { … {{call}} … })`, and start it with `run(<op>)` at the edge (`runMain` at program start)",
      },
    },
    docRow: 'D1 DL-484 and #3123',
  }),
);
