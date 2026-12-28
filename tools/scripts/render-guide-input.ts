import { readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { err, ok } from '@better-effect/core';
import type { Err, Result } from '@better-effect/core';
import { MigrationGuideError } from './migration-guide-error.ts';
import { isUnknownList } from '@better-effect/tools-io/unknown-list';
import { isRecord } from '@better-effect/kernel/guards';

export interface GuideMappingEntry {
  readonly key: string;
  readonly module: string;
  readonly member: string;
  readonly target: string;
  readonly outcome: string;
  readonly confidence: string;
  readonly group: string;
  readonly anchor: string;
  readonly deviations: readonly string[];
}

export interface GuideCatalogueRow {
  readonly id: string;
  readonly kind: string;
  readonly severity: 'error' | 'warn';
  readonly presets: readonly string[];
  readonly status: 'built' | 'backlog';
  readonly messages: Readonly<Record<string, { readonly what: string; readonly fix: string }>>;
}

export interface GuideDeviation {
  readonly id: string;
  readonly effectDefault: string;
  readonly ourDefault: string;
  readonly migration: string;
}

export interface GuideInput {
  readonly mapping: readonly GuideMappingEntry[];
  readonly catalogue: readonly GuideCatalogueRow[];
  readonly deviations: readonly GuideDeviation[];
}

export const DEVIATIONS_FILES: readonly string[] = Object.freeze([
  'docs/architecture/arc42/effect-deviations.md',
  'docs/architecture/arc42/effect-deviations-part2.md',
]);
export const CATALOGUE_SOURCE = 'packages/lint/src/catalogue.ts';
export const MAPPING_SOURCE = 'packages/lint/src/mapping.ts';

export const failure = (message: string): Err<MigrationGuideError> =>
  err(new MigrationGuideError({ message }));

async function loadExport(
  root: string,
  source: string,
  name: string,
): Promise<Result<readonly unknown[], MigrationGuideError>> {
  const loaded: unknown = await import(pathToFileURL(path.resolve(root, source)).href);
  const value = isRecord(loaded) ? loaded[name] : undefined;
  if (!isUnknownList(value)) return failure(`${source} does not export an array "${name}"`);
  return ok(value);
}

function str(row: Readonly<Record<string, unknown>>, key: string): string {
  const value = row[key];
  return typeof value === 'string' ? value : '';
}

function strings(row: Readonly<Record<string, unknown>>, key: string): readonly string[] {
  const value = row[key];
  return isUnknownList(value) ? value.filter((v): v is string => typeof v === 'string') : [];
}

function toMapping(row: unknown): GuideMappingEntry {
  const r = isRecord(row) ? row : {};
  return {
    key: str(r, 'key'),
    module: str(r, 'module'),
    member: str(r, 'member'),
    target: str(r, 'target'),
    outcome: str(r, 'outcome'),
    confidence: str(r, 'confidence'),
    group: str(r, 'group'),
    anchor: str(r, 'anchor'),
    deviations: strings(r, 'deviations'),
  };
}

function toCatalogue(row: unknown): GuideCatalogueRow {
  const r = isRecord(row) ? row : {};
  const messages: Record<string, { readonly what: string; readonly fix: string }> = {};
  const raw = r['messages'];
  if (isRecord(raw)) {
    for (const [id, message] of Object.entries(raw)) {
      const m = isRecord(message) ? message : {};
      messages[id] = { what: str(m, 'what'), fix: str(m, 'fix') };
    }
  }
  return {
    id: str(r, 'id'),
    kind: str(r, 'kind'),
    severity: r['severity'] === 'warn' ? 'warn' : 'error',
    presets: strings(r, 'presets'),
    status: r['status'] === 'built' ? 'built' : 'backlog',
    messages,
  };
}

function unescapeMarkdown(text: string): string {
  return text.replaceAll(/\\([^A-Za-z0-9\s])/g, '$1');
}

function parseDeviations(markdown: string): readonly GuideDeviation[] {
  const rows: GuideDeviation[] = [];
  for (const line of markdown.split('\n')) {
    const text = unescapeMarkdown(line.trim());
    if (!/^\|\s*DV-\d+\s*\|/.test(text)) continue;
    const parts = text
      .replace(/^\|/, '')
      .replace(/\|$/, '')
      .split('|')
      .map((part) => part.trim());
    const [id, effectDefault, ourDefault] = parts;
    const migration = parts.at(-1);
    if (id === undefined || effectDefault === undefined || ourDefault === undefined) continue;
    rows.push({ id, effectDefault, ourDefault, migration: migration ?? '' });
  }
  return rows;
}

function loadDeviations(root: string): Result<readonly GuideDeviation[], MigrationGuideError> {
  const rows: GuideDeviation[] = [];
  const fileOfId = new Map<string, string>();
  for (const file of DEVIATIONS_FILES) {
    for (const row of parseDeviations(readFileSync(path.resolve(root, file), 'utf8'))) {
      const first = fileOfId.get(row.id);
      if (first !== undefined) {
        return failure(`deviation ${row.id} is in ${first} and in ${file}: keep one row`);
      }
      fileOfId.set(row.id, file);
      rows.push(row);
    }
  }
  return ok(rows);
}

export async function loadInput(root: string): Promise<Result<GuideInput, MigrationGuideError>> {
  const mapping = await loadExport(root, MAPPING_SOURCE, 'MAPPING');
  if (mapping.kind !== 'ok') return mapping;
  const catalogue = await loadExport(root, CATALOGUE_SOURCE, 'CATALOGUE');
  if (catalogue.kind !== 'ok') return catalogue;
  const deviations = loadDeviations(root);
  if (deviations.kind !== 'ok') return deviations;
  return ok({
    mapping: mapping.value.map(toMapping),
    catalogue: catalogue.value.map(toCatalogue),
    deviations: deviations.value,
  });
}
