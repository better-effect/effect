import type { CatalogueRow } from '../../catalogue/row-types.ts';
import { defineRow } from '../../internal/define-row.ts';

export const row: CatalogueRow = Object.freeze(
  defineRow({
    id: 'no-detached-work',
    kind: 'enforce',
    goal: 'Work runs inside a structured scope (G5)',
    severity: 'error',
    needs: 'syntax-subset',
    fix: 'none',
    engine: 'L1',
    presets: ['recommended', 'strict', 'migrate-from-effect'],
    host: ['oxlint'],
    messages: {
      detachedWork: {
        what: 'Work is started outside the structured scope (`queueMicrotask`, `setTimeout` or `setImmediate` callbacks that call ops, `void run(...)`), so nobody waits for it or cancels it',
        fix: 'Use `waitUntil(op)` on the op context so the app owns the work; where no op context exists, give `run` a `waitUntil` sink',
      },
    },
    status: 'built',
    docRow: 'lint-and-tooling-plan §3',
  }),
);
