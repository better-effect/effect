import type { MappingRow } from './report.ts';

/** Written as the mapping hash when the lint package exposes no table. */
export const MAPPINGS_HASH_UNAVAILABLE = 'unavailable';

/** The lint mapping table as the report needs it. */
export interface MappingTable {
  readonly hash: string;
  readonly rows: ReadonlyMap<string, MappingRow>;
}

const OUTCOMES: readonly string[] = ['exact', 'inferred', 'defaulted', 'fallback'];
const CONFIDENCES: readonly string[] = ['high', 'medium', 'low'];

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null;
}

function strings(value: unknown): readonly string[] {
  return Array.isArray(value)
    ? (value as readonly unknown[]).filter((item): item is string => typeof item === 'string')
    : [];
}

function rowOf(entry: unknown): readonly [string, MappingRow] | undefined {
  if (!isRecord(entry)) return undefined;
  const { key, group, outcome, confidence, source } = entry;
  if (typeof key !== 'string' || typeof group !== 'string') return undefined;
  if (typeof outcome !== 'string' || !OUTCOMES.includes(outcome)) return undefined;
  if (typeof confidence !== 'string' || !CONFIDENCES.includes(confidence)) return undefined;
  return [
    key,
    {
      group,
      outcome: outcome as MappingRow['outcome'],
      confidence: confidence as MappingRow['confidence'],
      semantics: strings(entry['semantics']),
      decisions: strings(entry['decisions']),
      row: { id: key, ref: typeof source === 'string' ? source : '' },
    },
  ];
}

/** Reads `MAPPING` and `MAPPING_HASH` from `@better-effect/lint`; an empty table with the unavailable hash when it exports none. */
export async function loadMappingTable(): Promise<MappingTable> {
  try {
    const loaded: unknown = await import('@better-effect/lint');
    if (!isRecord(loaded)) return { hash: MAPPINGS_HASH_UNAVAILABLE, rows: new Map() };
    const table = loaded['MAPPING'];
    const hash = loaded['MAPPING_HASH'];
    const rows = new Map<string, MappingRow>();
    for (const entry of Array.isArray(table) ? (table as readonly unknown[]) : []) {
      const row = rowOf(entry);
      if (row !== undefined) rows.set(row[0], row[1]);
    }
    return { hash: typeof hash === 'string' ? hash : MAPPINGS_HASH_UNAVAILABLE, rows };
  } catch {
    return { hash: MAPPINGS_HASH_UNAVAILABLE, rows: new Map() };
  }
}
