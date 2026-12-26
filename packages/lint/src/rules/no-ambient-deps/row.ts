import type { CatalogueRow } from '../../catalogue/row-types.ts';
import { defineRow } from '../../internal/define-row.ts';

export const row: CatalogueRow = Object.freeze(
  defineRow({
    id: 'no-ambient-deps',
    kind: 'enforce',
    goal: 'Ops declare every dependency they read (G2)',
    severity: 'warn',
    needs: 'syntax-subset',
    fix: 'none',
    engine: 'L1',
    presets: ['recommended', 'strict', 'migrate-from-effect'],
    host: ['oxlint'],
    messages: {
      ambientDep: {
        what: 'An op reads `{{name}}`, a global or module-level singleton, instead of its deps, so the compiler cannot see the dependency',
        fix: "add it to the app's `deps.ts` and to the op's declared deps and read it from `deps`",
      },
    },
    status: 'built',
    docRow: 'lint-and-tooling-plan §3.2 #32',
  }),
);
