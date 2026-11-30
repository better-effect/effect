import type { MappingTable } from './mapping-table.ts';
import type { MappingRow, SiteInput } from './report.ts';
import type { SiteDraft } from './types.ts';

/** Group of a site whose mapping key is absent from the lint mapping table. */
export const UNMAPPED_GROUP = 'unmapped';

/** A name a generated module of the migrated project provides (structural view of the lint `GeneratedName`). */
export interface GeneratedNameRow {
  readonly name: string;
  readonly module: string;
  readonly typeOnly: boolean;
}

/** The report site and the mapping row behind it. */
export interface ResolvedSite {
  readonly site: SiteInput;
  readonly row: MappingRow;
}

/** Fate of a draft: rewritten by a fix, or left in place by the codemod. */
export type DraftFate = 'applied' | 'residual';

/**
 * Turns one codemod draft into a report site. Group, outcome, confidence and target come from the mapping row of the draft key;
 * a name the row introduces that a generated module provides makes the target kind `generated`; no row gives the group `unmapped`.
 */
export function resolveSite(
  draft: SiteDraft,
  fate: DraftFate,
  table: MappingTable,
  generated: readonly GeneratedNameRow[],
): ResolvedSite {
  throw new Error(
    `not implemented: ${draft.rule} ${fate} ${String(table.rows.size)} ${String(generated.length)}`,
  );
}
