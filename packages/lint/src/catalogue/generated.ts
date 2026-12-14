import type { CatalogueRow } from '../catalogue.ts';
import { ALL_ROWS as LEGACY_ROWS } from './rows.ts';
import { deepFreeze } from './internal-settings.ts';
import { row as noHandRolledCacheRow } from '../rules/no-hand-rolled-cache/row.ts';
import { row as noMixedBreakersRow } from '../rules/no-mixed-breakers/row.ts';
import { row as noMixedRateLimitersRow } from '../rules/no-mixed-rate-limiters/row.ts';

export const ALL_ROWS: readonly CatalogueRow[] = Object.freeze(deepFreeze<readonly CatalogueRow[]>([...LEGACY_ROWS, noHandRolledCacheRow, noMixedBreakersRow, noMixedRateLimitersRow]));
