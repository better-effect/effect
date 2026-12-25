import type { CatalogueRow } from '../../catalogue/row-types.ts';
import { defineRow } from '../../internal/define-row.ts';

export const row: CatalogueRow = Object.freeze(
  defineRow({
    id: 'fallible-returns-result',
    kind: 'enforce',
    severity: 'warn',
    needs: 'syntax-subset',
    fix: 'none',
    engine: 'L1',
    presets: ['recommended', 'strict', 'migrate-from-effect'],
    host: ['oxlint'],
    status: 'built',
    goal: 'A function that can fail says so in its return type; airlock files return Results and hold no one-line wrappers (DL-557)',
    messages: {
      fallibleNotResult: {
        what: 'The exported function `{{fn}}` can fail ({{reason}}), but its return type is not a `Result` or an op, so a caller cannot see the failure in the signature',
        fix: 'declare `Result<T, E>` as the return type of `{{fn}}`, return `ok(...)` for a value and `err(...)` for a failure, and keep `panic` for a defect',
      },
      airlockNotResult: {
        what: 'The function `{{fn}}` is in an airlock file, but its return type is not a `Result` or an op, so a failure can leave the border as a throw',
        fix: 'declare `Result<T, E>` as the return type of `{{fn}}`',
      },
      airlockWrapper: {
        what: 'The function `{{fn}}` only passes its parameters on to `{{callee}}`, so it adds a name and no behaviour',
        fix: 'call `{{callee}}` directly and delete `{{fn}}`',
      },
    },
    docRow: 'D1 DL-557 and #3528',
  }),
);
