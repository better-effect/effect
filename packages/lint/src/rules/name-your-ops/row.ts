import type { CatalogueRow } from '../../catalogue/row-types.ts';
import { defineRow } from '../../internal/define-row.ts';

export const row: CatalogueRow = Object.freeze(
  defineRow({
    id: 'name-your-ops',
    kind: 'enforce',
    goal: 'Ops have names in traces (QG-02)',
    severity: 'error',
    needs: 'syntax',
    fix: 'suggestion',
    engine: 'L1',
    presets: ['recommended', 'strict', 'migrate-from-effect'],
    host: ['oxlint'],
    messages: {
      unnamedOp: {
        what: 'An op is defined without a name, so its span, its stack frame and `liveOps` cannot say which op it is',
        fix: "name it where it is defined, `op<Spec>('chargeCard')(async ({ use, fail, deps, signal }) => ...)`; use `traced('name', x)` only for an extra span",
      },
      nameFromBinding: {
        what: 'The constant that holds the op already has a good name',
        fix: 'use `{{name}}` as the name of the op',
      },
    },
    status: 'built',
    docRow: 'lint-and-tooling-plan §3.2 #42',
  }),
);
