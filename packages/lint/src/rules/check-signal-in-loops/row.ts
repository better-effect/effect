import type { CatalogueRow } from '../../catalogue/row-types.ts';
import { defineRow } from '../../internal/define-row.ts';

export const row: CatalogueRow = Object.freeze(
  defineRow({
    id: 'check-signal-in-loops',
    kind: 'enforce',
    goal: 'Long loops can be cancelled (G5)',
    severity: 'warn',
    needs: 'syntax',
    fix: 'suggestion',
    engine: 'L1',
    presets: ['recommended', 'strict', 'migrate-from-effect'],
    host: ['oxlint'],
    messages: {
      loopIgnoresSignal: {
        what: 'A loop in an op never awaits and never checks the signal, so a cancel cannot interrupt it',
        fix: 'Add `signal.throwIfAborted()` in the loop body',
      },
      throwIfAborted: {
        what: 'Check the run signal at the start of each pass',
        fix: 'Add `<signal>.throwIfAborted();` as the first statement of the loop body',
      },
    },
    status: 'built',
    renamedFrom: 'loop-checks-signal',
    docRow: 'lint-and-tooling-plan §3',
  }),
);
