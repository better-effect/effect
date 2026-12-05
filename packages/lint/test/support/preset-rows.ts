import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { CATALOGUE } from '../../src/catalogue.ts';
import type { CatalogueRow } from '../../src/catalogue.ts';
import { isRecord } from '../../src/kit/ast.ts';
import { PLUGIN_PREFIX } from '../../src/presets.ts';
import type { PluginPresetName } from '../../src/presets.ts';

export const PRESET_NAMES: readonly PluginPresetName[] = [
  'recommended',
  'strict',
  'migrate-from-effect',
  'typed',
];

export const PACKAGE_ROOT = path.resolve(import.meta.dirname, '..', '..');

export function fullId(id: string): string {
  return `${PLUGIN_PREFIX}/${id}`;
}

export function row(id: string): CatalogueRow {
  const found = CATALOGUE.find((candidate) => candidate.id === id);
  assert(found !== undefined, `no row ${id}`);
  return found;
}

export function oxlintJson(name: string): {
  jsPlugins: unknown;
  rules: Record<string, unknown>;
} {
  const text = readFileSync(path.join(PACKAGE_ROOT, 'presets/oxlint', `${name}.json`), 'utf8');
  const parsed: unknown = JSON.parse(text);
  assert(isRecord(parsed), 'oxlint preset is not an object');
  const { jsPlugins, rules: ruleMap } = parsed;
  assert(isRecord(ruleMap), 'oxlint preset has no rules');
  return { jsPlugins, rules: { ...ruleMap } };
}
