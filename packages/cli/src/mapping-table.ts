import type { MappingRow } from './report.ts';
import type { GeneratedNameRow } from './report-sites.ts';

/** Written as the mapping hash when the lint package exposes no table. */
export const MAPPINGS_HASH_UNAVAILABLE = 'unavailable';

/** The lint mapping table as the report needs it. */
export interface MappingTable {
  readonly hash: string;
  readonly rows: ReadonlyMap<string, MappingRow>;
}

const OUTCOMES: readonly string[] = Object.freeze(['exact', 'inferred', 'defaulted', 'fallback']);
const CONFIDENCES: readonly string[] = Object.freeze(['high', 'medium', 'low']);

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
  const target = entry['target'];
  return [
    key,
    {
      group,
      outcome: outcome as MappingRow['outcome'],
      confidence: confidence as MappingRow['confidence'],
      semantics: strings(entry['semantics']),
      decisions: strings(entry['decisions']),
      ...(typeof target === 'string' ? { target } : {}),
      introduces: strings(entry['introduces']),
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

/** The `<rule>/<messageId>` ids of `@better-effect/lint` (`MESSAGE_KEY_WINS`) whose message key beats the key of the source text; empty when absent. */
export async function loadMessageKeyWins(): Promise<ReadonlySet<string>> {
  try {
    const loaded: unknown = await import('@better-effect/lint');
    const wins = isRecord(loaded) ? loaded['MESSAGE_KEY_WINS'] : undefined;
    const ids = wins instanceof Set ? [...(wins as ReadonlySet<unknown>)] : [];
    return new Set(ids.filter((id): id is string => typeof id === 'string'));
  } catch {
    return new Set();
  }
}

/** Names provided by the generated modules of the migrated project (`GENERATED_NAMES` of `@better-effect/lint`); empty when the lint package exposes none. */
export async function loadGeneratedNames(): Promise<readonly GeneratedNameRow[]> {
  try {
    const loaded: unknown = await import('@better-effect/lint');
    const names = isRecord(loaded) ? loaded['GENERATED_NAMES'] : undefined;
    const rows: GeneratedNameRow[] = [];
    for (const entry of Array.isArray(names) ? (names as readonly unknown[]) : []) {
      if (!isRecord(entry)) continue;
      const { name, module, typeOnly } = entry;
      if (typeof name === 'string' && typeof module === 'string') {
        rows.push({ name, module, typeOnly: typeOnly === true });
      }
    }
    return rows;
  } catch {
    return [];
  }
}

/** The `<rule>/<messageId>` to mapping key table of `@better-effect/lint` (`MESSAGE_KEYS`); empty when absent. */
export async function loadMessageKeys(): Promise<ReadonlyMap<string, string>> {
  try {
    const loaded: unknown = await import('@better-effect/lint');
    const keys = isRecord(loaded) ? loaded['MESSAGE_KEYS'] : undefined;
    return new Map(
      isRecord(keys)
        ? Object.entries(keys).filter(
            (pair): pair is [string, string] => typeof pair[1] === 'string',
          )
        : [],
    );
  } catch {
    return new Map();
  }
}
