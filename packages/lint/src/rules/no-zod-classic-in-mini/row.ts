import type { CatalogueRow } from '../../catalogue/row-types.ts';
import { defineRow } from '../../internal/define-row.ts';

export const row: CatalogueRow = Object.freeze(
  defineRow({
    id: 'no-zod-classic-in-mini',
    kind: 'enforce',
    severity: 'error',
    needs: 'syntax',
    goal: 'A file that uses `zod/mini` uses no classic zod import and no classic zod method (DL-104)',
    fix: 'none',
    engine: 'l1',
    presets: ['recommended', 'strict', 'migrate-from-effect'],
    docRow: 'lint-and-tooling-plan §3.2e #66',
    host: ['oxlint'],
    status: 'built',
    messages: {
      classicImportBesideMini: {
        what: 'This file imports `{{source}}` next to `zod/mini`, so classic zod and the mini form are both bundled',
        fix: 'use `import { z } from "zod/mini"` and function-form schemas such as `z.string().check(z.minLength(1))`; see `#rule-no-zod-classic-in-mini`',
      },
      classicMethodOnMini: {
        what: '`.{{method}}()` is a method of classic zod, and a `zod/mini` schema does not have it',
        fix: 'write the function form `{{form}}`; see `#rule-no-zod-classic-in-mini`',
      },
    },
  }),
);
