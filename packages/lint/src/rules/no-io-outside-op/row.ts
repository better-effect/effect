import type { CatalogueRow } from '../../catalogue.ts';
import { rootOffForRepo } from '../../catalogue/internal-settings.ts';
import { CHANGED_SOURCES, KERNEL } from '../../catalogue/scopes.ts';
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
    internal: [
      { gate: 'changed', level: 'off' },
      { gate: 'changed', level: 'error', files: CHANGED_SOURCES },
      { gate: 'changed', level: 'off', files: KERNEL },
      rootOffForRepo('37 findings in 9 files on main; turns on in #3130'),
    ],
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
