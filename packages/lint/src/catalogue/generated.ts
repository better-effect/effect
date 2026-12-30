import type { CatalogueRow } from './row-types.ts';
import { ALL_ROWS as LEGACY_ROWS } from './rows.ts';
import { deepFreeze } from './freeze.ts';
import { row as airlockNeedsLibraryCallRow } from '../rules/airlock-needs-library-call/row.ts';
import { row as fallibleReturnsResultRow } from '../rules/fallible-returns-result/row.ts';
import { row as noConflictingDepNamesRow } from '../rules/no-conflicting-dep-names/row.ts';
import { row as noHandRolledCacheRow } from '../rules/no-hand-rolled-cache/row.ts';
import { row as noIoOutsideOpRow } from '../rules/no-io-outside-op/row.ts';
import { row as noManualCauseRow } from '../rules/no-manual-cause/row.ts';
import { row as noMixedBreakersRow } from '../rules/no-mixed-breakers/row.ts';
import { row as noMixedRateLimitersRow } from '../rules/no-mixed-rate-limiters/row.ts';
import { row as noOkFlagUnionRow } from '../rules/no-ok-flag-union/row.ts';
import { row as noRaceWithSleepRow } from '../rules/no-race-with-sleep/row.ts';
import { row as noRepoPathsRow } from '../rules/no-repo-paths/row.ts';
import { row as noSettledAsCatchRow } from '../rules/no-settled-as-catch/row.ts';
import { row as noUncheckedPathRow } from '../rules/no-unchecked-path/row.ts';
import { row as noUnwrapAsThrowRow } from '../rules/no-unwrap-as-throw/row.ts';

export const ALL_ROWS: readonly CatalogueRow[] = Object.freeze(deepFreeze<readonly CatalogueRow[]>([...LEGACY_ROWS, airlockNeedsLibraryCallRow, fallibleReturnsResultRow, noConflictingDepNamesRow, noHandRolledCacheRow, noIoOutsideOpRow, noManualCauseRow, noMixedBreakersRow, noMixedRateLimitersRow, noOkFlagUnionRow, noRaceWithSleepRow, noRepoPathsRow, noSettledAsCatchRow, noUncheckedPathRow, noUnwrapAsThrowRow]));
