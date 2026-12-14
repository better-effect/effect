import type { CatalogueRow } from '../../catalogue.ts';
import { KERNEL, TEST } from '../../catalogue/globs.ts';
import { rootOff, testOff } from '../../catalogue/internal-settings.ts';
import { plan } from '../../catalogue/rows/factory.ts';
import { defineRow } from '../../internal/define-row.ts';

export const row: CatalogueRow = Object.freeze(
  defineRow(
    plan({
      id: 'no-hand-rolled-retry',
      goal: 'A hand-written retry loop or sleep is reported and names retry or sleep (DL-33)',
      severity: 'warn',
      needs: 'syntax',
      fix: 'none',
      letter: 'R',
      status: 'built',
      docRow: 'issue #3119',
      messages: {
        handRolledRetry: [
          'A loop that runs a call again after it fails is a retry written by hand, so it has no limit on wait, no filter and no abort',
          'Use `retry(op, { times: 3, retryOnError })` from `@better-effect/schedule`',
        ],
        handRolledSleep: [
          'A wait written by hand (`Atomics.wait`, a busy loop on the clock or `new Promise` around `setTimeout`) blocks the thread or ignores the abort signal',
          'Use `await sleep(250)` from the op context: `async ({ sleep }) => { await sleep(250); }`',
        ],
      },
      internal: [
        rootOff(KERNEL, 'DL-191: the kernel owns the host timer and implements sleep'),
        testOff('a test waits on a real host timer to drive the code under test'),
        { gate: 'changed', level: 'off', files: KERNEL },
        { gate: 'changed', level: 'off', files: TEST },
      ],
    }),
  ),
);
