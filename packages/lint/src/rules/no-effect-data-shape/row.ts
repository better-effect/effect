import type { CatalogueRow } from '../../catalogue/row-types.ts';
import { defineRow } from '../../internal/define-row.ts';

export const row: CatalogueRow = Object.freeze(
  defineRow({
    id: 'no-effect-data-shape',
    kind: 'enforce',
    goal: 'Plain data replaces Effect data shapes (CK-05, MR-04)',
    severity: 'error',
    needs: 'syntax',
    fix: 'none',
    engine: 'L1',
    presets: ['recommended', 'strict', 'migrate-from-effect'],
    host: ['oxlint'],
    messages: {
      effectDataShape: {
        what: "An object or comparison uses an Effect data shape (`_tag` of `'Some'`, `'None'`, `'Left'`, `'Right'`, `'Success'` or `'Failure'`), but better-effect uses plain data",
        fix: 'Use `T | undefined` for a missing value, a `Result` (`ok` / `err`) for success and failure, and `{ kind }` for your own variants',
      },
    },
    status: 'built',
    docRow: 'REPLAN-tooling §3.3 (CK-05)',
  }),
);
