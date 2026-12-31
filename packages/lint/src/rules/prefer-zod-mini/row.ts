import type { CatalogueRow } from '../../catalogue/row-types.ts';
import { defineRow } from '../../internal/define-row.ts';

export const row: CatalogueRow = Object.freeze(
  defineRow({
    id: 'prefer-zod-mini',
    kind: 'enforce',
    severity: 'warn',
    needs: 'syntax',
    goal: 'A project that says it uses `zod/mini` imports zod only from `zod/mini` (DL-104)',
    fix: 'none',
    engine: 'L1',
    presets: ['recommended', 'strict'],
    docRow: 'D1 DL-104 and DL-150',
    host: ['oxlint'],
    status: 'built',
    messages: {
      classicImport: {
        what: 'This file imports classic zod from `{{source}}` in a project that uses `zod/mini`',
        fix: 'use `import { z } from "zod/mini"` and function-form schemas such as `z.string().check(z.minLength(1))`; see `#rule-prefer-zod-mini`',
      },
    },
  }),
);
