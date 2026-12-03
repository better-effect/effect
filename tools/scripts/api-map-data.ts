/** What the API map loads beside the exports: tracking.json and the migration data. */
import { existsSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { byName, CATALOGUE_SOURCE, isRecord, MAPPING_SOURCE } from './api-map-model.ts';
import type { Migration, Tracking, TrackingEntry, UpgradeRow } from './api-map-model.ts';
import { BUNDLES_DIR, parseBundle, readBundles } from './render-export-migration.ts';

/** Parses tracking.json: an empty file is an empty map, a malformed one is rejected. */
export function parseTracking(text: string): Tracking {
  if (text.trim() === '') {
    return {};
  }
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('invalid tracking.json: not valid JSON');
  }
  if (!isRecord(data)) {
    throw new Error('invalid tracking.json: expected an object');
  }
  const result: Record<string, Record<string, TrackingEntry>> = {};
  for (const [key, exported] of Object.entries(data)) {
    if (!isRecord(exported) || Object.values(exported).some((value) => !isRecord(value))) {
      throw new Error(`invalid tracking.json: "${key}" must map export names to objects`);
    }
    result[key] = exported as Record<string, TrackingEntry>;
  }
  return result;
}

const strings = (value: unknown): readonly string[] =>
  Array.isArray(value)
    ? (value as readonly unknown[]).filter((item): item is string => typeof item === 'string')
    : [];
const text = (value: unknown): string => (typeof value === 'string' ? value : '');

async function loadArray(file: string, name: string): Promise<readonly unknown[]> {
  const loaded: unknown = await import(pathToFileURL(file).href);
  const value = isRecord(loaded) ? loaded[name] : undefined;
  if (!Array.isArray(value)) {
    throw new Error(`${file} does not export an array "${name}"`);
  }
  return value as readonly unknown[];
}

/** Reads the mapping table and the catalogue of the lint package; nothing is read when the files are absent (a fixture workspace). */
export async function loadMigration(root: string): Promise<Migration> {
  const mapping = path.join(root, MAPPING_SOURCE);
  const catalogue = path.join(root, CATALOGUE_SOURCE);
  const upgrade = existsSync(mapping)
    ? (await loadArray(mapping, 'MAPPING')).flatMap((entry): UpgradeRow[] =>
        isRecord(entry)
          ? [
              {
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
              },
            ]
          : [],
      )
    : [];
  const rules = existsSync(catalogue)
    ? (await loadArray(catalogue, 'CATALOGUE')).flatMap((row) =>
        isRecord(row) &&
        row['status'] === 'built' &&
        strings(row['presets']).includes('adopt') &&
        typeof row['id'] === 'string'
          ? [row['id']]
          : [],
      )
    : [];
  const bundlesDir = path.join(root, BUNDLES_DIR);
  const docs = existsSync(bundlesDir)
    ? [...readBundles(root)].flatMap(([name, text]) => parseBundle(name, text))
    : [];
  return { upgrade, adopt: { rules: rules.sort(byName) }, docs, links: new Map() };
}
