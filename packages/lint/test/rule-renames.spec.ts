/*
Feature: Lint rules renamed by DL-95 answer only to their new ids (owner decision Q23), and the severities are pinned
  As a user with a lint config that names the old rule ids
  I want each renamed rule to answer to its new id, and the old id to be no rule at all
  So that before v1 a rename is just a rename, and the repository itself speaks only the new ids

  Background:
    Given the five DL-95 renames, old id to new id:
      | old id                      | new id                    |
      | unique-tag                  | no-duplicate-error-name   |
      | no-nonexhaustive-tag-switch | no-nonexhaustive-switch   |
      | no-tag-class-mismatch       | no-name-class-mismatch    |
      | airlock-transient-safe      | no-unsafe-transient       |
      | consistent-dep-names        | no-conflicting-dep-names  |
    And no old id has an alias since owner decision Q23, including the sixth pair, `no-throw-failure` to `no-throw-in-op` (DL-122)
    And the first four are built plugin rules; the fifth is a backlog row whose finding comes from `better-effect check`

  @DL-95 @Q-LT-23 @Q-LT-31 @Q-LT-25
  Scenario: [RN-01] each new id is the catalogue row and remembers the old id
    When the catalogue is read
    Then a row has the new id and its `renamedFrom` is the old id
    And no row has the old id as its own id
    And the five built new ids are registered rules, and the five old ids are not registered rules

  @DL-95
  Scenario: [RN-02] presets name only the new ids, at the severity the rule had before
    When the presets are generated
    Then no preset holds an old id
    And `no-duplicate-error-name`, `no-name-class-mismatch` and `no-unsafe-transient` are errors in recommended, strict and migrate-from-effect
    And `no-nonexhaustive-switch` is a warning in recommended and an error in strict and migrate-from-effect
    And the internal preset holds the four new ids at error

  @DL-95 @Q23
  Scenario: [RN-03] no old id is a rule of the plugin
    When the plugin object is read
    Then none of the five old ids of the Background is in `plugin.rules`, nor `no-throw-failure`, nor `no-empty-catch`

  @Q23
  Scenario: [RN-04] no source file keeps the alias kit
    Given every TypeScript file under `src` of the package
    Then none of them holds the names `aliasRule`, `RENAMED_RULE_MESSAGE_ID` or `RULE_ALIASES`
    And the files `src/kit/alias-rule.ts` and `src/kit/rule-aliases.ts` do not exist

  @Q23
  Scenario: [RN-05] exceptional: a config that names an old built id finds no rule
    Given a flat config that registers the plugin under `@better-effect` and turns one of the four old built ids on at error
    When ESLint lints the source `export const a = 1;` with it, without a file name
    Then ESLint fails because it cannot find a rule of that name in the plugin, for each of the four old built ids

  @DL-95
  Scenario: [RN-06] the repository configs name only the new ids
    When `eslint.config.ts`, `rslint.config.ts` and `.oxlintrc.json` are read as text
    Then none of the six old ids appears in any of the three files

  @DL-95 @Q-LT-25
  Scenario: [RN-07] dependency-name conflicts are an error, underscore tags are an error, unused deps are a warning
    When the catalogue and the presets are read
    Then the row `no-conflicting-dep-names` has severity error
    And `no-underscore-tag` is an error in recommended and strict
    And `no-unused-deps` is a warning in recommended and an error in strict, migrate-from-effect and internal

  @DL-95 @Q-LT-22
  Scenario: [RN-08] the agent batch size default is ten
    When `CHECK_DEFAULTS` is read
    Then `agentBatchSize` is 10

Unit tests are generated from this BDD description.
*/
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { Linter } from 'eslint';
import type { ESLint } from 'eslint';
import { CATALOGUE } from '../src/catalogue.ts';
import { CHECK_DEFAULTS } from '../src/check-defaults.ts';
import { PLUGIN_PREFIX, plugin, presets } from '../src/presets.ts';
import { rules } from '../src/rules/index.ts';

const SOURCE_ROOT = path.resolve(import.meta.dirname, '../src');
const ALIAS_KIT_NAMES: readonly string[] = ['aliasRule', 'RENAMED_RULE_MESSAGE_ID', 'RULE_ALIASES'];

/** DL-95 and DL-122 renames of built rules. */
const BUILT_RENAMES: ReadonlyArray<readonly [string, string]> = [
  ['unique-tag', 'no-duplicate-error-name'],
  ['no-nonexhaustive-tag-switch', 'no-nonexhaustive-switch'],
  ['no-tag-class-mismatch', 'no-name-class-mismatch'],
  ['airlock-transient-safe', 'no-unsafe-transient'],
  ['no-throw-failure', 'no-throw-in-op'],
];
const ALL_RENAMES: ReadonlyArray<readonly [string, string]> = [
  ...BUILT_RENAMES,
  ['consistent-dep-names', 'no-conflicting-dep-names'],
];

const full = (id: string): string => `${PLUGIN_PREFIX}/${id}`;
const rowOf = (id: string) => CATALOGUE.find((row) => row.id === id);

describe('DL-95 rule renames', () => {
  for (const [oldId, newId] of ALL_RENAMES) {
    it(`[RN-01] ${newId} is the row and remembers ${oldId}`, () => {
      expect(rowOf(newId)?.renamedFrom).toBe(oldId);
      expect(rowOf(oldId)).toBeUndefined();
    });
  }

  it('[RN-01] the five built new ids are registered and the five old ids are not', () => {
    const registered = Object.keys(rules);
    for (const [oldId, newId] of BUILT_RENAMES) {
      expect(registered).toContain(newId);
      expect(registered).not.toContain(oldId);
    }
  });

  it('[RN-02] no preset holds an old id', () => {
    for (const preset of Object.values(presets)) {
      for (const [oldId] of ALL_RENAMES) expect(Object.keys(preset)).not.toContain(full(oldId));
    }
  });

  it('[RN-02] the new ids keep the severity of the old ones', () => {
    for (const id of ['no-duplicate-error-name', 'no-name-class-mismatch', 'no-unsafe-transient']) {
      expect(presets.recommended[full(id)]).toBe('error');
      expect(presets.strict[full(id)]).toBe('error');
      expect(presets['migrate-from-effect'][full(id)]).toBe('error');
      expect(presets.internal[full(id)]).toBe('error');
    }
    expect(presets.recommended[full('no-nonexhaustive-switch')]).toBe('warn');
    expect(presets.strict[full('no-nonexhaustive-switch')]).toBe('error');
    expect(presets['migrate-from-effect'][full('no-nonexhaustive-switch')]).toBe('error');
    expect(presets.internal[full('no-nonexhaustive-switch')]).toBe('error');
  });
});

describe('Q23 no aliases for renamed rules', () => {
  // @DL-95 @Q23
  it('[RN-03] no old id is a rule of the plugin', () => {
    for (const oldId of [...ALL_RENAMES.map(([id]) => id), 'no-empty-catch']) {
      expect(Object.keys(plugin.rules)).not.toContain(oldId);
    }
  });

  // @Q23
  it('[RN-04] no source file keeps the alias kit', () => {
    const files = readdirSync(SOURCE_ROOT, { recursive: true, encoding: 'utf8' }).filter((file) =>
      file.endsWith('.ts'),
    );
    expect(files).toContain('presets.ts');
    const holders = files.filter((file) => {
      const text = readFileSync(path.join(SOURCE_ROOT, file), 'utf8');
      return ALIAS_KIT_NAMES.some((name) => text.includes(name));
    });
    expect(holders).toEqual([]);
    expect(existsSync(path.join(SOURCE_ROOT, 'kit', 'alias-rule.ts'))).toBe(false);
    expect(existsSync(path.join(SOURCE_ROOT, 'kit', 'rule-aliases.ts'))).toBe(false);
  });

  // @Q23
  it('[RN-05] exceptional: a config that names an old built id finds no rule', () => {
    const dl95Ids = BUILT_RENAMES.map(([id]) => id).filter((id) => id !== 'no-throw-failure');
    expect(dl95Ids).toHaveLength(4);
    for (const oldId of dl95Ids) {
      const linter = new Linter({ cwd: process.cwd() });
      const config: Linter.Config[] = [
        {
          plugins: { '@better-effect': plugin as unknown as ESLint.Plugin },
          rules: { [`@better-effect/${oldId}`]: 'error' },
        },
      ];
      // No file name: with one, the config matches no file and ESLint returns without throwing.
      expect(() => linter.verify('export const a = 1;', config)).toThrow(
        new RegExp(`Could not find "${oldId}"`),
      );
    }
  });
});

describe('DL-95 repository configs and severities', () => {
  for (const file of ['eslint.config.ts', 'rslint.config.ts', '.oxlintrc.json']) {
    it(`[RN-06] ${file} names none of the old ids`, () => {
      const text = readFileSync(new URL(`../../../${file}`, import.meta.url), 'utf8');
      for (const [oldId] of ALL_RENAMES) expect(text).not.toContain(oldId);
    });
  }

  it('[RN-07] severities of the dep, underscore-tag and unused-deps rules', () => {
    expect(rowOf('no-conflicting-dep-names')?.severity).toBe('error');
    expect(presets.recommended[full('no-underscore-tag')]).toBe('error');
    expect(presets.strict[full('no-underscore-tag')]).toBe('error');
    expect(presets.recommended[full('no-unused-deps')]).toBe('warn');
    for (const name of ['strict', 'migrate-from-effect', 'internal'] as const) {
      expect(presets[name][full('no-unused-deps')]).toBe('error');
    }
  });

  it('[RN-08] the agent batch size default is ten', () => {
    expect(CHECK_DEFAULTS.agentBatchSize).toBe(10);
  });
});
