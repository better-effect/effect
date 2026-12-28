import type { CatalogueRow } from './row-types.ts';
import { plan } from './rows/factory.ts';
import { BORROWED_ENFORCE_ROWS } from './rows/enforce/borrowed.ts';
import { BOUNDARY_ROWS } from './rows/enforce/boundaries.ts';
import { FAILURE_AND_DOC_ROWS } from './rows/enforce/failures-and-docs.ts';
import { OP_AND_IMPORT_ROWS } from './rows/enforce/ops-and-imports.ts';
import { OUTCOME_ROWS } from './rows/enforce/outcomes.ts';
import { RESOURCE_ROWS } from './rows/enforce/resources.ts';
import { COMPOSITION_ROWS } from './rows/migrate/composition.ts';
import { RUNNING_ROWS } from './rows/migrate/running.ts';
import { SCHEMA_ROWS } from './rows/migrate/schema.ts';
import { SOURCE_FORM_ROWS } from './rows/migrate/source-forms.ts';
import { NAMING_ROWS } from './rows/naming.ts';
import { STRICT_TYPE_CHECKED_ROWS } from './rows/strict-type-checked/table.ts';

export const ALL_ROWS: readonly CatalogueRow[] = Object.freeze([
  ...RUNNING_ROWS,
  ...COMPOSITION_ROWS,
  ...SOURCE_FORM_ROWS,
  ...SCHEMA_ROWS,
  ...OUTCOME_ROWS,
  ...RESOURCE_ROWS,
  ...FAILURE_AND_DOC_ROWS,
  ...OP_AND_IMPORT_ROWS,
  ...BOUNDARY_ROWS,
  Object.freeze(
    plan({
      id: 'no-race-with-sleep',
      goal: 'A race against an op that only sleeps is written as `timeout` (DL-465)',
      severity: 'warn',
      needs: 'syntax',
      fix: 'none',
      letter: 'S',
      docRow: 'D1 DL-465 and #2900',
      messages: {
        raceWithSleep: [
          '`{{race}}` is a hand-written timeout, so callers never see a `TimeoutLimitError`',
          "Replace `{{race}}` with `{{replacement}}`. Add `TimeoutLimitError` to the op's `errors`",
        ],
      },
      status: 'built',
    }),
  ),
  ...BORROWED_ENFORCE_ROWS,
  ...NAMING_ROWS,
  ...STRICT_TYPE_CHECKED_ROWS,
]);
