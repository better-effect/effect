import type { CatalogueRow } from '../../catalogue/row-types.ts';
import { defineRow } from '../../internal/define-row.ts';

export const row: CatalogueRow = Object.freeze(
  defineRow({
    id: 'explicit-scope-exit',
    kind: 'enforce',
    goal: 'Scope exits are explicit after migration (DV-05)',
    severity: 'error',
    needs: 'syntax',
    fix: 'suggestion',
    engine: 'L1',
    presets: ['recommended', 'strict', 'migrate-from-effect'],
    host: ['oxlint'],
    messages: {
      missingOnExit: {
        what: 'A `scope(...)` call does not state how it ends its children, so that is a silent default',
        fix: "Pass `scope(fn, { onExit: 'abort' })`, which aborts the children still running, then waits for them",
      },
      addOnExitAbort: {
        what: 'This scope aborts the children still running when its body returns, then waits for them',
        fix: "State `scope(fn, { onExit: 'abort' })`",
      },
      addOnExitJoin: {
        what: 'This scope waits for the children still running when its body returns',
        fix: "State `scope(fn, { onExit: 'join' })`",
      },
    },
    status: 'built',
    docRow: 'REPLAN-tooling §3.3 (A4)',
  }),
);
