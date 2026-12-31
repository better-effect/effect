import assert from 'node:assert/strict';
import { describe, expect, it } from '@rstest/core';
import { CATALOGUE } from '../src/catalogue.ts';
import {
  BORROWED_TYPESCRIPT_FILES,
  OXLINT_PRESET_FILES,
  buildPresets,
  configs,
  plugin,
  presets,
} from '../src/presets.ts';
import type { FlatConfigEntry, PresetRules } from '../src/presets.ts';
import { borrowed } from '../src/presets/borrowed.ts';
import { PRESET_NAMES } from './support/preset-rows.ts';

const RULES_LABEL = 'plugin.rules';

const PLUGINS_KEY = 'plugins';

const OBJECT_NAME = 'extra';

const presetMap: Readonly<Record<string, PresetRules | undefined>> = presets;
const configMap: Readonly<Record<string, readonly FlatConfigEntry[] | undefined>> = configs;

function isObject(value: unknown): value is object {
  return typeof value === 'object' && value !== null;
}

function frozenProblems(value: unknown, label: string): readonly string[] {
  if (!isObject(value) || label === RULES_LABEL) return [];
  const own = Object.isFrozen(value) ? [] : [label];
  if (label.endsWith(`.${PLUGINS_KEY}`)) return own;
  return [
    ...own,
    ...Object.entries(value).flatMap(([key, child]) => frozenProblems(child, `${label}.${key}`)),
  ];
}

function addProperty(target: unknown): void {
  Object.defineProperty(target, OBJECT_NAME, { value: 1 });
}

describe('presets are deeply frozen at construction', () => {
  it('[MS-12] each record of presets is frozen and adding a rule to it throws a TypeError (invalid)', () => {
    for (const name of PRESET_NAMES) {
      expect(Object.isFrozen(presetMap[name]), name).toBe(true);
      expect(() => {
        addProperty(presetMap[name]);
      }, name).toThrow(TypeError);
    }
  });

  it('[MS-12] buildPresets returns six frozen records for the real catalogue (valid)', () => {
    const result = buildPresets(CATALOGUE);
    expect(Object.keys(result).toSorted()).toStrictEqual([...PRESET_NAMES].toSorted());
    expect(frozenProblems(result, 'presets')).toStrictEqual([]);
    expect(Object.keys(result.recommended).length).toBeGreaterThan(0);
  });

  it('[MS-12] buildPresets returns six frozen empty records for an empty catalogue (exceptional)', () => {
    const result = buildPresets([]);
    expect(frozenProblems(result, 'presets')).toStrictEqual([]);
    const resultMap: Readonly<Record<string, PresetRules | undefined>> = result;
    for (const name of PRESET_NAMES)
      expect(Object.keys(resultMap[name] ?? {}), name).toStrictEqual([]);
  });

  it('[MS-12] buildPresets returns frozen records when no row is shipped in a preset (exceptional)', () => {
    const onlyBorrowed = CATALOGUE.filter((row) => row.kind === 'borrowed');
    expect(onlyBorrowed.length).toBeGreaterThan(0);
    const result = buildPresets(onlyBorrowed);
    expect(frozenProblems(result, 'presets')).toStrictEqual([]);
    const resultMap: Readonly<Record<string, PresetRules | undefined>> = result;
    for (const name of PRESET_NAMES)
      expect(Object.keys(resultMap[name] ?? {}), name).toStrictEqual([]);
  });

  it('[MS-12] every config entry, its plugins record, its rules record and each rule entry array are frozen (valid)', () => {
    expect(frozenProblems(configs, 'configs')).toStrictEqual([]);
  });

  it('[MS-12] changing a rule level in a config entry or in its option array throws a TypeError (invalid)', () => {
    const entry = configs.recommended[0];
    assert.ok(entry !== undefined, 'configs.recommended has an entry');
    const level = entry.rules['no-empty'];
    assert.ok(typeof level === 'object', 'no-empty has an option array in recommended');
    expect(() => {
      Object.defineProperty(entry.rules, 'no-empty', { value: 'off' });
    }).toThrow(TypeError);
    expect(() => {
      Object.defineProperty(level, '0', { value: 'off' });
    }).toThrow(TypeError);
  });

  it('[MS-12][regression] borrowed, BORROWED_TYPESCRIPT_FILES and OXLINT_PRESET_FILES are deeply frozen (valid)', () => {
    expect(frozenProblems(borrowed, 'borrowed')).toStrictEqual([]);
    expect(frozenProblems(BORROWED_TYPESCRIPT_FILES, 'BORROWED_TYPESCRIPT_FILES')).toStrictEqual(
      [],
    );
    expect(frozenProblems(OXLINT_PRESET_FILES, 'OXLINT_PRESET_FILES')).toStrictEqual([]);
  });

  it('[MS-12][regression] plugin, plugin.meta, configs and the six arrays under configs are frozen (valid)', () => {
    expect(Object.isFrozen(plugin)).toBe(true);
    expect(Object.isFrozen(plugin.meta)).toBe(true);
    expect(Object.isFrozen(configs)).toBe(true);
    for (const name of PRESET_NAMES) expect(Object.isFrozen(configMap[name]), name).toBe(true);
  });

  it('[MS-12][regression] the frozen check does not descend into plugin.rules (exceptional)', () => {
    const rulesHolder = Object.freeze({ rules: { loose: { nested: {} } } });
    expect(frozenProblems(rulesHolder, 'plugin')).toStrictEqual([]);
    expect(frozenProblems(plugin, 'plugin').some((label) => label.startsWith(RULES_LABEL))).toBe(
      false,
    );
  });
});
