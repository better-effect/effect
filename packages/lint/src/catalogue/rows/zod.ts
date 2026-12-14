import type { CatalogueRow } from '../../catalogue.ts';
import { changedError, rootOff } from '../internal-settings.ts';
import { plan } from './factory.ts';

const ZOD_MINI_OPTIONS = Object.freeze({ validator: 'zod/mini' });

export const CLASSIC_ZOD_SUITE: readonly string[] = Object.freeze([
  'packages/schema/test/airlocks/conformance-zod.ts',
]);

const CLASSIC_ZOD_SUITE_REASON =
  'the classic half of the schema conformance suite imports classic zod on purpose';

export const ZOD_ROWS: readonly CatalogueRow[] = Object.freeze([
  Object.freeze(
    plan({
      id: 'no-zod-classic-in-mini',
      docRow: 'lint-and-tooling-plan §3.2e #66',
      goal: 'A file that uses `zod/mini` uses no classic zod import and no classic zod method (DL-104)',
      severity: 'error',
      needs: 'syntax',
      fix: 'none',
      letter: 'R',
      messages: {
        classicImportBesideMini: [
          'This file imports `{{source}}` next to `zod/mini`, so classic zod and the mini form are both bundled',
          'import `z` only from `zod/mini` and write each schema in the function form; see `#rule-no-zod-classic-in-mini`',
        ],
        classicMethodOnMini: [
          '`.{{method}}()` is a method of classic zod, and a `zod/mini` schema does not have it',
          'write the function form `{{form}}`; see `#rule-no-zod-classic-in-mini`',
        ],
      },
      status: 'built',
    }),
  ),
  Object.freeze(
    plan({
      id: 'prefer-zod-mini',
      docRow: 'D1 DL-104 and DL-150',
      goal: 'A project that says it uses `zod/mini` imports zod only from `zod/mini` (DL-104)',
      severity: 'warn',
      needs: 'syntax',
      fix: 'none',
      letter: 'RS',
      messages: {
        classicImport: [
          'This file imports classic zod from `{{source}}` in a project that uses `zod/mini`',
          'import `z` from `zod/mini` and write each schema in the function form; see `#rule-prefer-zod-mini`',
        ],
      },
      internal: [
        { gate: 'root', level: 'error', options: [ZOD_MINI_OPTIONS] },
        changedError(ZOD_MINI_OPTIONS),
        rootOff(CLASSIC_ZOD_SUITE, CLASSIC_ZOD_SUITE_REASON),
        { gate: 'changed', level: 'off', files: CLASSIC_ZOD_SUITE },
      ],
      status: 'built',
    }),
  ),
]);
