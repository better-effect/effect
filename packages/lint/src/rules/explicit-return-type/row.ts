import type { CatalogueRow } from '../../catalogue/row-types.ts';
import { defineRow } from '../../internal/define-row.ts';

export const row: CatalogueRow = Object.freeze(
  defineRow({
    id: 'explicit-return-type',
    kind: 'enforce',
    goal: 'Exported functions declare their return type, so op types stay visible',
    severity: 'warn',
    needs: 'syntax',
    fix: 'fix',
    engine: 'L1',
    presets: ['strict'],
    host: ['eslint'],
    requires: [{ flag: 'isolatedDeclarations', value: false }],
    messages: {
      missingReturnType: {
        what: 'An exported function has no declared return type',
        fix: 'Write the return type after the parameter list of this exported function, as in `function f(): T`',
      },
      addReturnType: {
        what: 'The return type is inferred only',
        fix: 'Add the inferred return type after the parameter list, as in `function f(): T`',
      },
    },
    status: 'built',
    docRow: 'REPLAN-tooling §3.3',
  }),
);
