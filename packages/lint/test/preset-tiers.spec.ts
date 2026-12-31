import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { rowOf } from '../src/catalogue.ts';
import type { CatalogueRow } from '../src/catalogue/row-types.ts';
import { plan } from '../src/catalogue/rows/factory.ts';
import { isRecord } from '../src/kit/ast.ts';
import {
  OXLINT_PRESET_FILES,
  buildPresets,
  configs,
  plugin,
  presetRowIds,
  presets,
  renderOxlintPreset,
} from '../src/presets.ts';
import type { FlatConfigEntry, PresetRules, RuleEntry } from '../src/presets.ts';
import { borrowed } from '../src/presets/borrowed.ts';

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
  'no-undeclared-use',
  'no-unmapped-failure',
];
const STRICT_ONLY_TYPE_ROWS: readonly string[] = [
  'no-leaky-failure-body',
  'no-tag-on-data',
  'no-untyped-failure',
];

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
  host: ['eslint', 'oxlint'],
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

function warnOf(entry: RuleEntry): RuleEntry {
  return typeof entry === 'string' ? 'warn' : ['warn', ...entry.slice(1)];
}

function warnLevelRules(
  rules: Readonly<Record<string, RuleEntry>>,
): Readonly<Record<string, RuleEntry>> {
  return Object.fromEntries(Object.entries(rules).map(([id, entry]) => [id, warnOf(entry)]));
}

function rulesAt(tier: string, index: number): Readonly<Record<string, RuleEntry>> {
  return (configMap[tier] ?? [])[index]?.rules ?? {};
}

describe('user preset tiers', () => {
  it('[TN-01] configs holds the six tiers and no typed', () => {
    expect(Object.keys(configs).toSorted()).toStrictEqual(TIERS);
    expect(Object.keys(configs)).not.toContain('typed');
  });

  it('[TN-02] presets holds the six tiers and no internal', () => {
    expect(Object.keys(presets).toSorted()).toStrictEqual(TIERS);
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

  it('[TN-04] strict-type-checked repeats every strict rule and holds the seven type rows at error', () => {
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

  it('[TN-06] adopt holds every strict rule at warn and nothing else', () => {
    const adoptRows = presetMap['adopt'] ?? {};
    const strictRows = presetMap['strict'] ?? {};
    expect(Object.keys(strictRows).length).toBeGreaterThan(0);
    expect(Object.keys(adoptRows).toSorted()).toStrictEqual(Object.keys(strictRows).toSorted());
    expect(adoptRows, 'plugin rows').toStrictEqual(warnLevelRules(strictRows));
    const adoptRules = rulesAt('adopt', 0);
    const strictRules = rulesAt('strict', 0);
    expect(Object.keys(adoptRules).toSorted()).toStrictEqual(Object.keys(strictRules).toSorted());
    expect(adoptRules, 'core entries').toStrictEqual(warnLevelRules(strictRules));
    const adoptTypescript = rulesAt('adopt', 1);
    const strictTypescript = rulesAt('strict', 1);
    expect(Object.keys(adoptTypescript).toSorted()).toStrictEqual(
      Object.keys(strictTypescript).toSorted(),
    );
    expect(adoptTypescript, 'TypeScript-only entry').toStrictEqual(
      warnLevelRules(strictTypescript),
    );
  });

  it('[TN-07] a row that lists adopt is in adopt at warn', () => {
    const result: RuleMap = buildPresets([rowWith('adopt-only-row', ['adopt'])]);
    expect(result['adopt']).toStrictEqual({ [full('adopt-only-row')]: 'warn' });
    expect(result['recommended']).toStrictEqual({});
  });

  it('[TN-08] a row that names the retired preset typed is left out of every preset (invalid)', () => {
    const result: RuleMap = buildPresets([rowWith('typed-row', ['typed'])]);
    expect(Object.keys(result).toSorted()).toStrictEqual(TIERS);
    for (const rows of Object.values(result)) {
      expect(Object.keys(rows ?? {})).toStrictEqual([]);
    }
  });

  it('[TN-09] no-leaky-failure-body, no-tag-on-data and no-untyped-failure are in strict-type-checked and not in recommended-type-checked', () => {
    for (const id of STRICT_ONLY_TYPE_ROWS) {
      expect(Object.keys(folded('strict-type-checked')), id).toContain(full(id));
      expect(Object.keys(folded('recommended-type-checked')), id).not.toContain(full(id));
      expect(Object.keys(presetMap['recommended-type-checked'] ?? {}), id).not.toContain(full(id));
    }
  });

  it('[TN-10] the oxlint files and OXLINT_PRESET_FILES hold recommended, strict and migrate-from-effect (exceptional: adopt and the type-checked tiers have no oxlint file)', () => {
    expect(OXLINT_PRESET_FILES).toStrictEqual(['recommended', 'strict', 'migrate-from-effect']);
    for (const name of OXLINT_PRESET_FILES) {
      const shipped = readFileSync(path.join(PACKAGE_ROOT, `presets/oxlint/${name}.json`), 'utf8');
      expect(shipped, name).toBe(renderOxlintPreset(name));
    }
    for (const name of ['adopt', 'recommended-type-checked', 'strict-type-checked']) {
      expect(existsSync(path.join(PACKAGE_ROOT, `presets/oxlint/${name}.json`)), name).toBe(false);
    }
  });

  it('[TN-11][regression] internal is neither a key of presets nor of configs', () => {
    expect(Object.keys(presets)).not.toContain('internal');
    expect(Object.keys(configs)).not.toContain('internal');
  });

  it('[TN-12] the plugin configs hold the six tier keys and no typed or all', () => {
    expect(Object.keys(plugin.configs).toSorted()).toStrictEqual(TIERS);
  });

  it('[TN-13][regression] recommended, strict, migrate-from-effect and adopt hold neither promise rule, and no oxlint render names them', () => {
    for (const name of ['recommended', 'strict', 'migrate-from-effect', 'adopt']) {
      for (const rule of borrowed.typed) {
        expect(Object.keys(folded(name)), `${name}: ${rule.id}`).not.toContain(rule.id);
      }
    }
    for (const name of OXLINT_PRESET_FILES) {
      const parsed: unknown = JSON.parse(renderOxlintPreset(name));
      const rulesOfRender = isRecord(parsed) ? parsed['rules'] : undefined;
      for (const rule of borrowed.typed) {
        expect(
          isRecord(rulesOfRender) ? Object.keys(rulesOfRender) : [],
          `${name}: ${rule.id}`,
        ).not.toContain(rule.id);
      }
    }
  });

  it('[TN-14][regression] both type-checked tiers hold each borrowed.typed rule that their row lists, at error with its options, in a TypeScript-only entry', () => {
    for (const name of ['recommended-type-checked', 'strict-type-checked']) {
      const entries = configMap[name] ?? [];
      const own = entries.filter((entry) => entry.files !== undefined);
      expect(own.length, name).toBeGreaterThan(0);
      const typedEntry = own.find((entry) => borrowed.typed.some((rule) => rule.id in entry.rules));
      for (const rule of borrowed.typed) {
        const row = rowOf(rule.id.replace('@typescript-eslint/', ''));
        if (row?.presets.some((preset) => preset === name) !== true) continue;
        const expected: RuleEntry =
          rule.options.length === 0 ? 'error' : ['error', ...rule.options];
        expect(typedEntry?.rules[rule.id], `${name}: ${rule.id}`).toStrictEqual(expected);
      }
    }
  });

  it('[TN-15][regression] a T row that needs types is in both type-checked tiers and no type-free tier', () => {
    const row = plan({
      id: 'typed-t-row',
      goal: 'a synthetic T row for the tier guard',
      severity: 'error',
      needs: 'types',
      fix: 'none',
      letter: 'T',
      what: 'a row of letter T that needs types.',
      how: 'list the row in the type-checked tiers of TYPE_CHECKED_OF.',
    });
    expect(row.presets).toStrictEqual(['recommended-type-checked', 'strict-type-checked']);
  });

  it('[TN-16][regression] presets and presetRowIds of a type-checked tier leave out the rules that only its base tier lists, and its config runs them', () => {
    for (const [tier, base] of [
      ['recommended-type-checked', 'recommended'],
      ['strict-type-checked', 'strict'],
    ] as const) {
      const ids = presetRowIds(tier);
      expect(Object.keys(presets[tier]).toSorted(), tier).toStrictEqual(ids.map(full).toSorted());
      const baseOnly = presetRowIds(base).filter((id) => !ids.includes(id));
      expect(baseOnly.length, tier).toBeGreaterThan(0);
      expect(Object.keys(folded(tier)), tier).toStrictEqual(
        expect.arrayContaining(baseOnly.map(full)),
      );
    }
  });
});
