import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { rowOf } from '../src/catalogue.ts';
import type { CatalogueRow } from '../src/catalogue.ts';
import {
  OXLINT_PRESET_FILES,
  buildPresets,
  configs,
  plugin,
  presets,
  renderOxlintPreset,
} from '../src/presets.ts';
import type { FlatConfigEntry, PresetRules, RuleEntry } from '../src/presets.ts';

const PACKAGE_ROOT = path.resolve(import.meta.dirname, '..');
const PREFIX = '@better-effect';
const TIERS: readonly string[] = [
  'adopt',
  'migrate-from-effect',
  'recommended',
  'recommended-type-checked',
  'strict',
  'strict-type-checked',
];
const BASE_OF: Readonly<Record<string, string>> = {
  'recommended-type-checked': 'recommended',
  'strict-type-checked': 'strict',
};
const RECOMMENDED_TYPE_ROWS: readonly string[] = [
  'no-orphan-promise',
  'no-retry-if',
  'no-unmapped-failure',
];
const STRICT_ONLY_TYPE_ROWS: readonly string[] = ['no-leaky-failure-body', 'no-tag-on-data'];

const BASE_ROW: CatalogueRow = {
  id: 'no-pipe-chains',
  kind: 'enforce',
  goal: 'a synthetic row for tier cases',
  severity: 'warn',
  needs: 'syntax',
  fix: 'none',
  engine: 'L1',
  presets: ['recommended'],
  messages: {},
  status: 'built',
  docRow: 'test',
};

type EntryMap = Readonly<Record<string, readonly FlatConfigEntry[] | undefined>>;
type RuleMap = Readonly<Record<string, PresetRules | undefined>>;

const configMap: EntryMap = configs;
const presetMap: RuleMap = presets;

function full(id: string): string {
  return `${PREFIX}/${id}`;
}

function levelOf(entry: RuleEntry | undefined): string | undefined {
  return typeof entry === 'string' ? entry : entry?.[0];
}

function folded(tier: string): Readonly<Record<string, RuleEntry>> {
  const out: Record<string, RuleEntry> = {};
  for (const entry of configMap[tier] ?? []) {
    for (const [id, value] of Object.entries(entry.rules)) out[id] = value;
  }
  return out;
}

function rowWith(id: string, names: readonly string[]): CatalogueRow {
  return Object.assign({}, BASE_ROW, { id, presets: names });
}

describe('user preset tiers', () => {
  it('[TN-01] configs holds the six tiers and no typed', () => {
    expect(Object.keys(configs).sort()).toEqual(TIERS);
    expect(Object.keys(configs)).not.toContain('typed');
  });

  it('[TN-02] presets holds the six tiers plus internal', () => {
    expect(Object.keys(presets).sort()).toEqual([...TIERS, 'internal']);
  });

  it('[TN-03] recommended-type-checked repeats every recommended rule and adds the type rows of recommended', () => {
    const tier = folded('recommended-type-checked');
    const base = folded('recommended');
    expect(Object.keys(base).length).toBeGreaterThan(0);
    for (const id of Object.keys(base)) expect(Object.keys(tier), id).toContain(id);
    for (const id of RECOMMENDED_TYPE_ROWS) {
      expect(levelOf(tier[full(id)]), id).toBe(rowOf(id)?.severity);
    }
  });

  it('[TN-04] strict-type-checked repeats every strict rule and holds the five type rows at error', () => {
    const tier = folded('strict-type-checked');
    const base = folded('strict');
    expect(Object.keys(base).length).toBeGreaterThan(0);
    for (const id of Object.keys(base)) expect(Object.keys(tier), id).toContain(id);
    for (const id of [...RECOMMENDED_TYPE_ROWS, ...STRICT_ONLY_TYPE_ROWS]) {
      expect(levelOf(tier[full(id)]), id).toBe('error');
    }
  });

  it('[TN-05] the final level of each rule of the base tier is the same in its type-checked tier', () => {
    for (const [tierName, baseName] of Object.entries(BASE_OF)) {
      const tier = folded(tierName);
      const base = folded(baseName);
      expect(Object.keys(base).length, baseName).toBeGreaterThan(0);
      for (const [id, entry] of Object.entries(base)) {
        expect(levelOf(tier[id]), `${tierName}: ${id}`).toBe(levelOf(entry));
      }
    }
  });

  it('[TN-06] adopt holds every recommended rule at warn and nothing else', () => {
    const adopt = folded('adopt');
    const recommended = folded('recommended');
    expect(Object.keys(recommended).length).toBeGreaterThan(0);
    expect(Object.keys(adopt).sort()).toEqual(Object.keys(recommended).sort());
    for (const id of Object.keys(recommended)) expect(levelOf(adopt[id]), id).toBe('warn');
    expect(presetMap['adopt']).toEqual(
      Object.fromEntries(Object.keys(presets.recommended).map((id) => [id, 'warn'])),
    );
  });

  it('[TN-07] a row that lists adopt is in adopt at warn', () => {
    const result: RuleMap = buildPresets([rowWith('adopt-only-row', ['adopt'])]);
    expect(result['adopt']).toEqual({ [full('adopt-only-row')]: 'warn' });
    expect(result['recommended']).toEqual({});
  });

  it('[TN-08] a row that names typed makes buildPresets throw a message with the row and the preset (invalid)', () => {
    expect(() => buildPresets([rowWith('typed-row', ['typed'])])).toThrow(
      /catalogue row "typed-row" names unknown preset "typed"/,
    );
  });

  it('[TN-09] no-leaky-failure-body and no-tag-on-data are in strict-type-checked and not in recommended-type-checked', () => {
    for (const id of STRICT_ONLY_TYPE_ROWS) {
      expect(Object.keys(folded('strict-type-checked')), id).toContain(full(id));
      expect(Object.keys(folded('recommended-type-checked')), id).not.toContain(full(id));
      expect(Object.keys(presetMap['recommended-type-checked'] ?? {}), id).not.toContain(full(id));
    }
  });

  it('[TN-10][regression] the oxlint files and OXLINT_PRESET_FILES are unchanged (exceptional: adopt and the type-checked tiers have no oxlint file)', () => {
    expect(OXLINT_PRESET_FILES).toEqual(['recommended', 'migrate-from-effect']);
    for (const name of OXLINT_PRESET_FILES) {
      const shipped = readFileSync(path.join(PACKAGE_ROOT, `presets/oxlint/${name}.json`), 'utf8');
      expect(shipped, name).toBe(renderOxlintPreset(name));
    }
    for (const name of ['adopt', 'strict', 'recommended-type-checked', 'strict-type-checked']) {
      expect(existsSync(path.join(PACKAGE_ROOT, `presets/oxlint/${name}.json`)), name).toBe(false);
    }
  });

  it('[TN-11][regression] internal is still strict plus its own rows', () => {
    const internal = Object.keys(presets.internal);
    for (const id of Object.keys(presets.strict)) expect(internal, id).toContain(id);
    for (const id of internal.filter((name) => !(name in presets.strict))) {
      expect(rowOf(id.replace(`${PREFIX}/`, ''))?.presets, id).toContain('internal');
    }
    expect(new Set(Object.values(presets.internal))).toEqual(new Set(['error']));
  });

  it('[TN-12] the plugin configs hold the six tier keys and no typed or all', () => {
    expect(Object.keys(plugin.configs).sort()).toEqual(TIERS);
  });
});
