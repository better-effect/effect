import type { MappingTable } from './mapping-table.ts';
import type { MappingRow, SiteInput } from './report-model.ts';
import type { SiteDraft } from './types.ts';

export const UNMAPPED_GROUP = 'unmapped';

export interface GeneratedNameRow {
  readonly name: string;
  readonly module: string;
  readonly typeOnly: boolean;
}

export interface ResolvedSite {
  readonly site: SiteInput;
  readonly row: MappingRow;
}

export type DraftFate = 'applied' | 'residual';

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

function fallbackOf(draft: SiteDraft, fate: DraftFate): SiteInput['fallback'] {
  if (fate !== 'residual') return undefined;
  return { kind: 'f3', reason: draft.message === '' ? NO_REASON : draft.message };
}

function targetFor(known: MappingRow | undefined, fate: DraftFate): SiteInput['to'] | undefined {
  return known === undefined && fate === 'residual' ? LEFT_IN_PLACE : undefined;
}

const LEFT_IN_PLACE: SiteInput['to'] = Object.freeze({ kind: 'byo-package' });

const NO_REASON = 'no message';

const NO_KEY = 'unmapped/unknown';

function unmappedKey(draft: SiteDraft): string {
  if (draft.key !== undefined && draft.key !== '') return draft.key;
  return draft.rule === '' && draft.messageID === '' ? NO_KEY : `${draft.rule}/${draft.messageID}`;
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
