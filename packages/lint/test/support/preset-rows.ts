import { readFileSync } from 'node:fs';
import path from 'node:path';
import { rowOf } from '../../src/catalogue.ts';
import type { CatalogueRow, PresetName } from '../../src/catalogue/row-types.ts';
import { isRecord } from '../../src/kit/ast.ts';
import { PLUGIN_PREFIX } from '../../src/presets.ts';

export const PRESET_NAMES: readonly PresetName[] = [
  'recommended',
  'recommended-type-checked',
  'strict',
  'strict-type-checked',
  'migrate-from-effect',
  'adopt',
];
export const PACKAGE_ROOT = path.resolve(import.meta.dirname, '..', '..');
export const MISSING_COMMAND = 'be-no-such-command-712';

export function fullId(id: string): string {
  return `${PLUGIN_PREFIX}/${id}`;
}

export function row(id: string): CatalogueRow | undefined {
  return rowOf(id);
}

export function oxlintJSON(name: string): {
  jsPlugins: unknown;
  rules: Record<string, unknown>;
} {
  const text = readFileSync(path.join(PACKAGE_ROOT, 'presets/oxlint', `${name}.json`), 'utf8');
  const parsed: unknown = JSON.parse(text);
  const jsPlugins = isRecord(parsed) ? parsed['jsPlugins'] : undefined;
  const ruleMap = isRecord(parsed) ? parsed['rules'] : undefined;
  return { jsPlugins, rules: isRecord(ruleMap) ? { ...ruleMap } : {} };
}
