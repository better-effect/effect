import type { CatalogueRow } from '../../catalogue/row-types.ts';
import { defineRow } from '../../internal/define-row.ts';

export const row: CatalogueRow = Object.freeze(
  defineRow({
    id: 'forward-signal',
    kind: 'enforce',
    goal: 'Cancellable calls receive the run signal (G3)',
    severity: 'error',
    needs: 'syntax-subset',
    fix: 'fix',
    engine: 'L1',
    presets: ['recommended', 'strict', 'migrate-from-effect'],
    host: ['eslint'],
    messages: {
      missingSignal: {
        what: 'This call can be cancelled but the run signal is not passed, so cancelling will not stop it',
        fix: 'Add `{ signal }` to the call options (options go last)',
      },
      addSignal: {
        what: 'The run signal is not passed',
        fix: 'Pass `signal` in the call options, as in `{ signal }`',
      },
      unlinkedControllerSignal: {
        what: '`{{controller}}.signal` is not linked to the run signal, so cancelling the op does not stop this work',
        fix: 'Replace `{{controller}}.signal` with `AbortSignal.any([{{run}}, {{controller}}.signal])`',
      },
    },
    status: 'built',
    renamedFrom: 'no-dropped-signal',
    docRow: 'lint-and-tooling-plan §3',
  }),
);
