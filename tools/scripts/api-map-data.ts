import { existsSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { err, ok } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import { ApiMapError } from './api-map-error.ts';
import { parseJson } from '@better-effect/tools-io/script-io';
import { byName, CATALOGUE_SOURCE, isRecord, MAPPING_SOURCE } from './api-map-model.ts';
import type { Decision, Migration, Tracking, TrackingEntry, UpgradeRow } from './api-map-model.ts';
import type { ExportMigrationError } from './export-migration-error.ts';
import { BUNDLES_DIR, parseBundle, readBundles } from './render-export-migration.ts';
import type { ModuleDoc } from './render-export-migration.ts';
import { isUnknownList } from '@better-effect/tools-io/unknown-list';

const INVALID_JSON_MESSAGE = 'invalid tracking.json: not valid JSON';

const TRACKING_FILE = 'tracking.json';

const failure = (message: string): Result<never, ApiMapError> => err(new ApiMapError({ message }));

const isNumber = (value: unknown): value is number => typeof value === 'number';
const isString = (value: unknown): value is string => typeof value === 'string';
const isAbsentOr = (value: unknown, test: (item: unknown) => boolean): boolean =>
  value === undefined || test(value);
const isEveryOf = (value: unknown, test: (item: unknown) => boolean): boolean =>
  isUnknownList(value) && value.every(test);

const isDecision = (value: unknown): value is Decision =>
  isRecord(value) &&
  isString(value['id']) &&
  isString(value['url']) &&
  isAbsentOr(value['offset'], isNumber) &&
  isAbsentOr(value['line'], isNumber);

const isTrackingEntry = (value: unknown): value is TrackingEntry =>
  isRecord(value) &&
  isAbsentOr(value['issues'], (issues) => isEveryOf(issues, isNumber)) &&
  isAbsentOr(value['decisions'], (decisions) => isEveryOf(decisions, isDecision)) &&
  isAbsentOr(value['notes'], isString);

function trackingEntriesOf(value: unknown): Record<string, TrackingEntry> | undefined {
  if (!isRecord(value)) return undefined;
  const pairs: (readonly [string, TrackingEntry])[] = [];
  for (const [name, entry] of Object.entries(value)) {
    if (!isTrackingEntry(entry)) return undefined;
    pairs.push([name, entry]);
  }
  return Object.fromEntries(pairs);
}

function trackingOf(data: Readonly<Record<string, unknown>>): Result<Tracking, ApiMapError> {
  const pairs: (readonly [string, Record<string, TrackingEntry>])[] = [];
  for (const [key, exported] of Object.entries(data)) {
    const entries = trackingEntriesOf(exported);
    if (entries === undefined) {
      return failure(`invalid tracking.json: "${key}" must map export names to tracking entries`);
    }
    pairs.push([key, entries]);
  }
  return ok(Object.fromEntries(pairs));
}

export async function parseTracking(text: string): Promise<Result<Tracking, ApiMapError>> {
  if (text.trim() === '') return ok({});
  const data = await parseJson(text, TRACKING_FILE);
  if (data.kind === 'failure') return failure(INVALID_JSON_MESSAGE);
  if (data.kind !== 'ok') return data;
  if (!isRecord(data.value)) return failure('invalid tracking.json: expected an object');
  return trackingOf(data.value);
}

const strings = (value: unknown): readonly string[] =>
  isUnknownList(value) ? value.filter(isString) : [];
const text = (value: unknown): string => (typeof value === 'string' ? value : '');

async function loadArray(
  file: string,
  name: string,
): Promise<Result<readonly unknown[], ApiMapError>> {
  const loaded: unknown = await import(pathToFileURL(file).href);
  const value = isRecord(loaded) ? loaded[name] : undefined;
  return isUnknownList(value) ? ok(value) : failure(`${file} does not export an array "${name}"`);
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
    adopt: { rules: [...rules.value].toSorted(byName) },
    docs: docs.value,
    links: new Map(),
  });
}
