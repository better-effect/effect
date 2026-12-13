import type { CatalogueRow } from '../catalogue.ts';
import { ALL_ROWS as LEGACY_ROWS } from './rows.ts';
import { deepFreeze } from './internal-settings.ts';

export const ALL_ROWS: readonly CatalogueRow[] = Object.freeze(deepFreeze<readonly CatalogueRow[]>([...LEGACY_ROWS]));
