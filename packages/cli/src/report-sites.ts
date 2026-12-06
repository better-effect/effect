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
  const known = draft.key === undefined || draft.key === '' ? undefined : table.rows.get(draft.key);
  const fallback = fallbackOf(draft, fate);
  const key = known === undefined ? unmappedKey(draft) : (draft.key ?? unmappedKey(draft));
  const row = known ?? unmappedRow(key, draft, fate);
  const site: SiteInput = {
    file: draft.file,
    line: draft.line,
    column: draft.column,
    from: { module: key, name: draft.rule },
    to: targetFor(known, fate) ?? targetOf(row, generated),
    key,
    ...(fallback === undefined ? {} : { fallback }),
  };
  return { site, row };
}

/** F3 fallback of a leftover draft; none for an applied one. */
function fallbackOf(draft: SiteDraft, fate: DraftFate): SiteInput['fallback'] {
  if (fate !== 'residual') return undefined;
  return { kind: 'F3', reason: draft.message === '' ? NO_REASON : draft.message };
}

/** Fixed target of a leftover site without a mapping row; undefined when the row decides. */
function targetFor(known: MappingRow | undefined, fate: DraftFate): SiteInput['to'] | undefined {
  return known === undefined && fate === 'residual' ? LEFT_IN_PLACE : undefined;
}

/** Target of a leftover site no mapping row describes: the code stays as written and its owner supplies the replacement. */
const LEFT_IN_PLACE: SiteInput['to'] = Object.freeze({ kind: 'byo-package' });

/** Reason recorded for a leftover site whose diagnostic had no text. */
const NO_REASON = 'no message';

/** Placeholder key of a draft that has neither a key nor a rule and message id. */
const NO_KEY = 'unmapped/unknown';

/** Key of a site with no mapping row: the draft key as given, else `<rule>/<messageId>`. */
function unmappedKey(draft: SiteDraft): string {
  if (draft.key !== undefined && draft.key !== '') return draft.key;
  return draft.rule === '' && draft.messageId === '' ? NO_KEY : `${draft.rule}/${draft.messageId}`;
}

function unmappedRow(key: string, draft: SiteDraft, fate: DraftFate): MappingRow {
  return {
    group: UNMAPPED_GROUP,
    outcome: fate === 'applied' ? 'inferred' : 'fallback',
    confidence: fate === 'applied' ? 'medium' : 'low',
    semantics: [],
    decisions: [],
    row: { id: key, ref: draft.rule },
  };
}

/** Where a rewrite of this row ends up: a platform feature, a generated module, or a better-effect package. */
function targetOf(row: MappingRow, generated: readonly GeneratedNameRow[]): SiteInput['to'] {
  if (row.target === 'platform') return { kind: 'native' };
  const introduced = row.introduces ?? [];
  const matches = generated.filter((entry) => introduced.includes(entry.name));
  const emitted = matches.find((entry) => !entry.typeOnly) ?? matches[0];
  if (emitted !== undefined) {
    return { kind: 'generated', module: emitted.module, name: emitted.name };
  }
  return row.target === undefined
    ? { kind: 'better-effect' }
    : { kind: 'better-effect', module: row.target };
}
