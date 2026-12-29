import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { Linter } from 'eslint';
import type { ESLint } from 'eslint';
import { CATALOGUE } from '../src/catalogue.ts';
import { CHECK_DEFAULTS } from '../src/check-defaults.ts';
import { isRecord } from '../src/kit/ast.ts';
import { PLUGIN_PREFIX, plugin, presets } from '../src/presets.ts';
import { rules } from '../src/rules/index.ts';

const isEslintPlugin = (value: unknown): value is ESLint.Plugin => isRecord(value);

const pluginsOf = (value: unknown): Record<string, ESLint.Plugin> =>
  isEslintPlugin(value) ? { '@better-effect': value } : {};

const SOURCE_ROOT = path.resolve(import.meta.dirname, '../src');
const ALIAS_KIT_NAMES: readonly string[] = ['aliasRule', 'RENAMED_RULE_MESSAGE_ID', 'RULE_ALIASES'];

const BUILT_RENAMES: readonly (readonly [string, string])[] = [
  ['unique-tag', 'no-duplicate-error-name'],
  ['no-nonexhaustive-tag-switch', 'no-nonexhaustive-switch'],
  ['no-tag-class-mismatch', 'no-name-class-mismatch'],
  ['airlock-transient-safe', 'no-unsafe-transient'],
  ['no-throw-failure', 'no-throw-in-op'],
  ['require-abandon-after', 'bound-hard-deadlines'],
  ['loop-checks-signal', 'check-signal-in-loops'],
  ['no-raw-throwing-call', 'no-raw-library-call'],
  ['require-using', 'no-undisposed-handle'],
  ['no-traced-single-op', 'no-redundant-span'],
];
const ALL_RENAMES: readonly (readonly [string, string])[] = [
  ...BUILT_RENAMES,
  ['consistent-dep-names', 'no-conflicting-dep-names'],
];

const full = (id: string): string => `${PLUGIN_PREFIX}/${id}`;
const rowOf = (id: string) => CATALOGUE.find((row) => row.id === id);

describe('DL-95 rule renames', () => {
  for (const [oldId, newId] of ALL_RENAMES) {
    it(`[RRN-01] ${newId} is the row and remembers ${oldId}`, () => {
      expect(rowOf(newId)?.renamedFrom).toBe(oldId);
      expect(rowOf(oldId)).toBeUndefined();
    });
  }

  it('[RRN-02] the ten built new ids are registered and the ten old ids are not', () => {
    const registered = Object.keys(rules);
    for (const [oldId, newId] of BUILT_RENAMES) {
      expect(registered).toContain(newId);
      expect(registered).not.toContain(oldId);
    }
  });

  it('[RRN-03] no preset holds an old id', () => {
    expect(ALL_RENAMES).not.toHaveLength(0);
    for (const preset of Object.values(presets)) {
      for (const [oldId] of ALL_RENAMES) expect(Object.keys(preset)).not.toContain(full(oldId));
    }
  });

  it('[RRN-04] the new ids keep the severity of the old ones, and no-nonexhaustive-switch is an error everywhere', () => {
    for (const id of ['no-duplicate-error-name', 'no-name-class-mismatch', 'no-unsafe-transient']) {
      expect(presets.recommended[full(id)]).toBe('error');
      expect(presets.strict[full(id)]).toBe('error');
      expect(presets['migrate-from-effect'][full(id)]).toBe('error');
    }
    expect(presets.recommended[full('no-nonexhaustive-switch')]).toBe('error');
    expect(presets.strict[full('no-nonexhaustive-switch')]).toBe('error');
    expect(presets['migrate-from-effect'][full('no-nonexhaustive-switch')]).toBe('error');
  });
});

describe('Q23 no aliases for renamed rules', () => {
  it('[RRN-05] no old id is a rule of the plugin', () => {
    for (const oldId of [...ALL_RENAMES.map(([id]) => id), 'no-empty-catch']) {
      expect(Object.keys(plugin.rules)).not.toContain(oldId);
    }
  });

  it('[RRN-06] no source file keeps the alias kit', () => {
    const files = readdirSync(SOURCE_ROOT, { recursive: true, encoding: 'utf8' }).filter((file) =>
      file.endsWith('.ts'),
    );
    expect(files).toContain('presets.ts');
    const holders = files.filter((file) => {
      const text = readFileSync(path.join(SOURCE_ROOT, file), 'utf8');
      return ALIAS_KIT_NAMES.some((name) => text.includes(name));
    });
    expect(holders).toStrictEqual([]);
    expect(existsSync(path.join(SOURCE_ROOT, 'kit', 'alias-rule.ts'))).toBe(false);
    expect(existsSync(path.join(SOURCE_ROOT, 'kit', 'rule-aliases.ts'))).toBe(false);
  });

  it('[RRN-07] exceptional: a config that names an old built id finds no rule', () => {
    const dl95Ids = BUILT_RENAMES.map(([id]) => id).filter((id) => id !== 'no-throw-failure');
    expect(dl95Ids).toHaveLength(9);
    for (const oldId of dl95Ids) {
      const linter = new Linter({ cwd: process.cwd() });
      const config: Linter.Config[] = [
        {
          plugins: pluginsOf(plugin),
          rules: { [`@better-effect/${oldId}`]: 'error' },
        },
      ];
      expect(() => linter.verify('export const a = 1;', config)).toThrow(
        new RegExp(`Could not find "${oldId}"`),
      );
    }
  });
});

describe('DL-95 repository configs and severities', () => {
  for (const file of ['eslint.config.ts', '.oxlintrc.json']) {
    it(`[RRN-08] ${file} names none of the old ids`, () => {
      const text = readFileSync(new URL(`../../../${file}`, import.meta.url), 'utf8');
      for (const [oldId] of ALL_RENAMES) expect(text).not.toContain(oldId);
    });
  }

  it('[RRN-09] severities of the dep, underscore-tag and unused-deps rules', () => {
    expect(rowOf('no-conflicting-dep-names')?.severity).toBe('error');
    expect(presets.recommended[full('no-underscore-tag')]).toBe('error');
    expect(presets.strict[full('no-underscore-tag')]).toBe('error');
    expect(presets.recommended[full('no-unused-deps')]).toBe('warn');
    for (const name of ['strict', 'migrate-from-effect'] as const) {
      expect(presets[name][full('no-unused-deps')]).toBe('error');
    }
  });

  it('[RRN-10] the agent batch size default is ten', () => {
    expect(CHECK_DEFAULTS.agentBatchSize).toBe(10);
  });
});
