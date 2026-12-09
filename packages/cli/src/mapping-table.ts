import { attempt } from './airlocks/attempt.ts';
import { isRecord } from './codemod-rules.ts';
import type { MappingRow } from './report.ts';
import type { GeneratedNameRow } from './report-sites.ts';

export const MAPPINGS_HASH_UNAVAILABLE = 'unavailable';

export interface MappingTable {
  readonly hash: string;
  readonly rows: ReadonlyMap<string, MappingRow>;
}

const OUTCOMES: readonly MappingRow['outcome'][] = Object.freeze([
  'exact',
  'inferred',
  'defaulted',
  'fallback',
]);
const CONFIDENCES: readonly MappingRow['confidence'][] = Object.freeze(['high', 'medium', 'low']);

function isList(value: unknown): value is readonly unknown[] {
  return Array.isArray(value);
}

function isSet(value: unknown): value is ReadonlySet<unknown> {
  return value instanceof Set;
}

function isOutcome(value: unknown): value is MappingRow['outcome'] {
  return OUTCOMES.some((outcome) => outcome === value);
}

function isConfidence(value: unknown): value is MappingRow['confidence'] {
  return CONFIDENCES.some((confidence) => confidence === value);
}

function strings(value: unknown): readonly string[] {
  return isList(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

function rowOf(entry: unknown): readonly [string, MappingRow] | undefined {
  if (!isRecord(entry)) return undefined;
  const { key, group, outcome, confidence, source } = entry;
  if (typeof key !== 'string' || typeof group !== 'string') return undefined;
  if (!isOutcome(outcome) || !isConfidence(confidence)) return undefined;
  const target = entry['target'];
  return [
    key,
    {
      group,
      outcome,
      confidence,
      semantics: strings(entry['semantics']),
      decisions: strings(entry['decisions']),
      ...(typeof target === 'string' ? { target } : {}),
      introduces: strings(entry['introduces']),
      row: { id: key, ref: typeof source === 'string' ? source : '' },
    },
  ];
}

async function readLint<Value>(
  read: (exported: unknown) => Value,
  empty: () => Value,
): Promise<Value> {
  const loaded = await attempt(async () => read(await import('@better-effect/lint')));
  return loaded.ok ? loaded.value : empty();
}

function exportOf(exported: unknown, name: string): unknown {
  return isRecord(exported) ? exported[name] : undefined;
}

function noTable(): MappingTable {
  return { hash: MAPPINGS_HASH_UNAVAILABLE, rows: new Map() };
}

function tableOf(exported: unknown): MappingTable {
  const table = exportOf(exported, 'MAPPING');
  const hash = exportOf(exported, 'MAPPING_HASH');
  const rows = new Map<string, MappingRow>();
  for (const entry of isList(table) ? table : []) {
    const row = rowOf(entry);
    if (row !== undefined) rows.set(row[0], row[1]);
  }
  return { hash: typeof hash === 'string' ? hash : MAPPINGS_HASH_UNAVAILABLE, rows };
}

function winsOf(exported: unknown): ReadonlySet<string> {
  const wins = exportOf(exported, 'MESSAGE_KEY_WINS');
  const ids = isSet(wins) ? [...wins] : [];
  return new Set(ids.filter((id): id is string => typeof id === 'string'));
}

function generatedNamesOf(exported: unknown): readonly GeneratedNameRow[] {
  const names = exportOf(exported, 'GENERATED_NAMES');
  const rows: GeneratedNameRow[] = [];
  for (const entry of isList(names) ? names : []) {
    if (!isRecord(entry)) continue;
    const { name, module, typeOnly } = entry;
    if (typeof name === 'string' && typeof module === 'string') {
      rows.push({ name, module, typeOnly: typeOnly === true });
    }
  }
  return rows;
}

function messageKeysOf(exported: unknown): ReadonlyMap<string, string> {
  const keys = exportOf(exported, 'MESSAGE_KEYS');
  return new Map(
    isRecord(keys)
      ? Object.entries(keys).filter((pair): pair is [string, string] => typeof pair[1] === 'string')
      : [],
  );
}

export async function loadMappingTable(): Promise<MappingTable> {
  return await readLint(tableOf, noTable);
}

export async function loadMessageKeyWins(): Promise<ReadonlySet<string>> {
  return await readLint(winsOf, () => new Set<string>());
}

export async function loadGeneratedNames(): Promise<readonly GeneratedNameRow[]> {
  return await readLint(generatedNamesOf, () => []);
}

export async function loadMessageKeys(): Promise<ReadonlyMap<string, string>> {
  return await readLint(messageKeysOf, () => new Map<string, string>());
}
