import { existsSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { err, ok } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import { ApiMapError } from './api-map-error.ts';
import { parseJson } from './airlocks/api-map-io.ts';
import { byName, CATALOGUE_SOURCE, isRecord, MAPPING_SOURCE } from './api-map-model.ts';
import type { Migration, Tracking, TrackingEntry, UpgradeRow } from './api-map-model.ts';
import type { ExportMigrationError } from './export-migration-error.ts';
import { BUNDLES_DIR, parseBundle, readBundles } from './render-export-migration.ts';
import type { ModuleDoc } from './render-export-migration.ts';

const failure = (message: string): Result<never, ApiMapError> => err(new ApiMapError({ message }));

function trackingOf(data: Readonly<Record<string, unknown>>): Result<Tracking, ApiMapError> {
  const result: Record<string, Record<string, TrackingEntry>> = {};
  for (const [key, exported] of Object.entries(data)) {
    if (!isRecord(exported) || Object.values(exported).some((value) => !isRecord(value))) {
      return failure(`invalid tracking.json: "${key}" must map export names to objects`);
    }
    result[key] = exported as Record<string, TrackingEntry>;
  }
  return ok(result);
}

export async function parseTracking(text: string): Promise<Result<Tracking, ApiMapError>> {
  if (text.trim() === '') return ok({});
  const data = await parseJson(text);
  if (data.kind !== 'ok') return data;
  if (!isRecord(data.value)) return failure('invalid tracking.json: expected an object');
  return trackingOf(data.value);
}

const strings = (value: unknown): readonly string[] =>
  Array.isArray(value)
    ? (value as readonly unknown[]).filter((item): item is string => typeof item === 'string')
    : [];
const text = (value: unknown): string => (typeof value === 'string' ? value : '');

async function loadArray(
  file: string,
  name: string,
): Promise<Result<readonly unknown[], ApiMapError>> {
  const loaded: unknown = await import(pathToFileURL(file).href);
  const value = isRecord(loaded) ? loaded[name] : undefined;
  return Array.isArray(value)
    ? ok(value as readonly unknown[])
    : failure(`${file} does not export an array "${name}"`);
}

const upgradeRowOf = (entry: Readonly<Record<string, unknown>>): UpgradeRow => ({
  key: text(entry['key']),
  target: text(entry['target']),
  replacement: text(entry['replacement']),
  introduces: strings(entry['introduces']),
  outcome: text(entry['outcome']),
  confidence: text(entry['confidence']),
  fix: text(entry['fix']),
  group: text(entry['group']),
  anchor: text(entry['anchor']),
  deviations: strings(entry['deviations']),
  decisions: strings(entry['decisions']),
});

const adoptRuleOf = (row: unknown): readonly string[] =>
  isRecord(row) &&
  row['status'] === 'built' &&
  strings(row['presets']).includes('adopt') &&
  typeof row['id'] === 'string'
    ? [row['id']]
    : [];

async function loadRows<A>(
  file: string,
  name: string,
  read: (entry: unknown) => readonly A[],
): Promise<Result<readonly A[], ApiMapError>> {
  if (!existsSync(file)) return ok([]);
  const rows = await loadArray(file, name);
  return rows.kind === 'ok' ? ok(rows.value.flatMap(read)) : rows;
}

const carried = <A>(result: Result<A, ExportMigrationError>): Result<A, ApiMapError> =>
  result.kind === 'failure' ? failure(result.error.message) : result;

function loadDocs(root: string): Result<readonly ModuleDoc[], ApiMapError> {
  if (!existsSync(path.join(root, BUNDLES_DIR))) return ok([]);
  const bundles = carried(readBundles(root));
  if (bundles.kind !== 'ok') return bundles;
  const docs: ModuleDoc[] = [];
  for (const [name, content] of bundles.value) {
    const parsed = carried(parseBundle(name, content));
    if (parsed.kind !== 'ok') return parsed;
    docs.push(...parsed.value);
  }
  return ok(docs);
}

export async function loadMigration(root: string): Promise<Result<Migration, ApiMapError>> {
  const upgrade = await loadRows(path.join(root, MAPPING_SOURCE), 'MAPPING', (entry) =>
    isRecord(entry) ? [upgradeRowOf(entry)] : [],
  );
  if (upgrade.kind !== 'ok') return upgrade;
  const rules = await loadRows(path.join(root, CATALOGUE_SOURCE), 'CATALOGUE', adoptRuleOf);
  if (rules.kind !== 'ok') return rules;
  const docs = loadDocs(root);
  if (docs.kind !== 'ok') return docs;
  return ok({
    upgrade: upgrade.value,
    adopt: { rules: [...rules.value].sort(byName) },
    docs: docs.value,
    links: new Map(),
  });
}
