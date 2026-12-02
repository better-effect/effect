/*
Feature: Lint rules renamed by DL-95 keep a deprecated alias, and the severities are pinned
  As a user with a lint config that names the old rule ids
  I want each renamed rule to answer to its new id, and the old id to keep working while it warns
  So that a rename never silently turns a rule off, and the repository itself speaks only the new ids

  Background:
    Given the five DL-95 renames, old id to new id:
      | old id                      | new id                    |
      | unique-tag                  | no-duplicate-error-name   |
      | no-nonexhaustive-tag-switch | no-nonexhaustive-switch   |
      | no-tag-class-mismatch       | no-name-class-mismatch    |
      | airlock-transient-safe      | no-unsafe-transient       |
      | consistent-dep-names        | no-conflicting-dep-names  |
    And the sixth pair, `no-throw-failure` to `no-throw-in-op` (DL-122), has no alias since owner decision Q23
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

  @DL-95 @DL-66 @Q23
  Scenario: [RN-03] every old built DL-95 id is kept as a deprecated alias in the plugin
    When the plugin object is read
    Then `RULE_ALIASES` maps exactly the four old built DL-95 ids to their new ids
    And each of those old ids is in `plugin.rules`, its meta says `deprecated: true` and `replacedBy` is the one full new id `@better-effect/<new id>`
    And no new id is marked deprecated
    And `consistent-dep-names` is not an alias, because it was never a registered rule
    And `no-throw-failure` is not in `plugin.rules`

  @DL-95 @DL-66
  Scenario: [RN-04] an alias warns once per file that its id is renamed
    Given a source file with nothing wrong in it
    When it is linted with the old id enabled
    Then there is exactly one report, with message id `renamedRule`
    And its text names the old id, the new id and says to rename the config entry
    And linting the same file with the new id enabled gives no report

  @DL-95 @DL-66
  Scenario: [RN-05] an alias still finds what the new rule finds
    Given a source file in which two failure classes carry the same name
    When it is linted with the old id `unique-tag` enabled
    Then the reports are one `renamedRule` and one `duplicateTag`
    And linting the same file with the new id `no-duplicate-error-name` gives only the `duplicateTag` report
    And an alias with several findings still gives one `renamedRule` per file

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
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from '@rstest/core';
import { Linter } from 'eslint';
import type { ESLint } from 'eslint';
import tseslint from 'typescript-eslint';
import { CATALOGUE } from '../src/catalogue.ts';
import { CHECK_DEFAULTS } from '../src/check-defaults.ts';
import { RULE_ALIASES } from '../src/kit/rule-aliases.ts';
import { resetRegistries } from '../src/kit/program-registry.ts';
import { PLUGIN_PREFIX, plugin, presets } from '../src/presets.ts';
import { rules } from '../src/rules/index.ts';

/** DL-95 renames of built rules; each old id is still a deprecated alias. */
const ALIASED_RENAMES: ReadonlyArray<readonly [string, string]> = [
  ['unique-tag', 'no-duplicate-error-name'],
  ['no-nonexhaustive-tag-switch', 'no-nonexhaustive-switch'],
  ['no-tag-class-mismatch', 'no-name-class-mismatch'],
  ['airlock-transient-safe', 'no-unsafe-transient'],
];
const BUILT_RENAMES: ReadonlyArray<readonly [string, string]> = [
  ...ALIASED_RENAMES,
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

interface AliasMeta {
  readonly deprecated?: boolean;
  readonly replacedBy?: readonly string[];
}

function metaOf(id: string): AliasMeta {
  const meta: unknown = plugin.rules[id]?.meta;
  return typeof meta === 'object' && meta !== null ? { ...meta } : {};
}

describe('DL-95 deprecated aliases', () => {
  it('[RN-03] RULE_ALIASES maps exactly the four old built DL-95 ids to their new ids', () => {
    expect(RULE_ALIASES).toEqual(Object.fromEntries(ALIASED_RENAMES));
  });

  it('[RN-03] no-throw-failure is not in plugin.rules (Q23)', () => {
    expect(Object.keys(plugin.rules)).not.toContain('no-throw-failure');
  });

  for (const [oldId, newId] of ALIASED_RENAMES) {
    it(`[RN-03] ${oldId} is a deprecated alias of ${newId} in the plugin`, () => {
      expect(Object.keys(plugin.rules)).toContain(oldId);
      expect(metaOf(oldId).deprecated).toBe(true);
      expect(metaOf(oldId).replacedBy).toEqual([full(newId)]);
      expect(metaOf(newId).deprecated).not.toBe(true);
    });
  }

  it('[RN-03] consistent-dep-names is not an alias', () => {
    expect(Object.keys(RULE_ALIASES)).not.toContain('consistent-dep-names');
    expect(Object.keys(plugin.rules)).not.toContain('consistent-dep-names');
  });
});

function lint(code: string, ruleId: string, file: string): readonly string[] {
  const linter = new Linter({ cwd: process.cwd() });
  const config: Linter.Config[] = [
    {
      files: ['**/*.ts'],
      languageOptions: { parser: tseslint.parser },
      plugins: { be: plugin as unknown as ESLint.Plugin },
      rules: { [`be/${ruleId}`]: 'warn' },
    },
  ];
  return linter.verify(code, config, { filename: file }).map((m) => m.messageId ?? m.message);
}

const CLEAN = [
  "import { Tagged } from '@better-effect/core';",
  "export class Gone extends Tagged('Gone')<{}> {}",
  '',
].join('\n');
const TWICE = [
  "import { Tagged } from '@better-effect/core';",
  "export class A extends Tagged('Same')<{}> {}",
  "export class B extends Tagged('Same')<{}> {}",
  '',
].join('\n');
const THRICE = `${TWICE}export class C extends Tagged('Same')<{}> {}\n`;

describe('DL-95 alias behaviour', () => {
  beforeEach(() => {
    resetRegistries();
  });

  it('[RN-04] an alias gives one renamedRule report on a clean file, the new id none', () => {
    expect(lint(CLEAN, 'unique-tag', 'src/clean.ts')).toEqual(['renamedRule']);
    expect(lint(CLEAN, 'no-duplicate-error-name', 'src/clean-new.ts')).toEqual([]);
  });

  it('[RN-04] the renamedRule text names the old id, the new id and the config entry', () => {
    const linter = new Linter({ cwd: process.cwd() });
    const config: Linter.Config[] = [
      {
        files: ['**/*.ts'],
        languageOptions: { parser: tseslint.parser },
        plugins: { be: plugin as unknown as ESLint.Plugin },
        rules: { 'be/airlock-transient-safe': 'warn' },
      },
    ];
    const [message] = linter.verify(CLEAN, config, { filename: 'src/text.ts' });
    expect(message?.messageId).toBe('renamedRule');
    expect(message?.message).toContain('airlock-transient-safe');
    expect(message?.message).toContain('no-unsafe-transient');
    expect(message?.message).toContain('config');
  });

  it('[RN-05] an alias reports renamedRule plus what the new rule finds; the new id only the finding', () => {
    expect([...lint(TWICE, 'unique-tag', 'src/two-old.ts')].sort()).toEqual([
      'duplicateTag',
      'renamedRule',
    ]);
    resetRegistries();
    expect(lint(TWICE, 'no-duplicate-error-name', 'src/two-new.ts')).toEqual(['duplicateTag']);
  });

  it('[RN-05] an alias with several findings still gives one renamedRule per file', () => {
    const reports = lint(THRICE, 'unique-tag', 'src/three-old.ts');
    expect(reports.filter((id) => id === 'renamedRule')).toHaveLength(1);
    expect(reports.filter((id) => id === 'duplicateTag')).toHaveLength(2);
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
