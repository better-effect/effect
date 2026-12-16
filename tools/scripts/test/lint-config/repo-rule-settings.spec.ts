import { fail } from 'node:assert/strict';
import { describe, expect, it } from '@rstest/core';
import { CATALOGUE, rowOf } from '../../../../packages/lint/src/catalogue.ts';
import type { CatalogueRow } from '../../../../packages/lint/src/catalogue.ts';
import { NAMING_OPTIONS } from '../../../../packages/lint/src/catalogue/rows/naming.ts';
import { borrowed } from '../../../../packages/lint/src/presets.ts';
import { REPO_ONLY_IDS } from '../../../../packages/lint/test/support/catalogue-constants.ts';
import type { HostBlock, InternalSetting } from '../../../../packages/lint/src/repo/rule-blocks.ts';
import { expandScope, scopeRef } from '../../../../packages/lint/src/repo/scopes.ts';
import type { Scope } from '../../../../packages/lint/src/repo/scopes.ts';
import {
  RULE_OVERRIDES,
  RULE_SETTINGS,
  settingsOf,
  unknownSettingIDs,
} from '../../lint-config/rule-settings.ts';
import { PACKAGE_SRC, SRC } from '../../lint-config/scope-names.ts';
import { defaultSettings } from '../../lint-config/settings.ts';
import { REPO_SCOPES, repoGateBlocks as gateBlocks } from './repo-scopes.ts';

const NAMING_ROW = 'naming-convention';
const NAMING_RULE = '@typescript-eslint/naming-convention';
const ASSERTION_ROW = 'consistent-type-assertions';
const ASSERTION_RULE = `@typescript-eslint/${ASSERTION_ROW}`;
const NEVER = { assertionStyle: 'never' };
const TYPESCRIPT_FILES: readonly string[] = ['**/*.ts'];

const catalogueRow = (id: string): CatalogueRow => {
  const found = rowOf(id);
  if (found === undefined) fail(`the catalogue has no row ${id}`);
  return found;
};

const settingsOfID = (id: string): readonly InternalSetting[] => settingsOf(catalogueRow(id));

const globsOf = (files: Scope | undefined): readonly string[] =>
  expandScope(files ?? [], REPO_SCOPES);

const ruleNamesOf = (blocks: readonly HostBlock[]): readonly string[] =>
  blocks.flatMap((block) => Object.keys(block.rules));

const entryOf = (blocks: readonly HostBlock[], name: string): unknown =>
  blocks.map((block) => block.rules[name]).findLast((entry) => entry !== undefined);

const rootOptionsOf = (id: string): unknown =>
  settingsOfID(id).find((setting) => setting.gate === 'root')?.options;

const recommendedOptionsOf = (id: string): unknown =>
  borrowed.recommended.find((candidate) => candidate.id === id)?.options;

describe('[repo-rule-settings] the repository config says where each catalogue rule runs', () => {
  it('[RRS-01] every rule that the settings tables name is a catalogue row', () => {
    expect(unknownSettingIDs()).toStrictEqual([]);
    expect(Object.keys(RULE_SETTINGS).length).toBeGreaterThan(0);
    expect(Object.keys(RULE_OVERRIDES).length).toBeGreaterThan(0);
  });

  it('[RRS-02] a rule with no table entry gets the default settings: root at its severity and changed for a recommended rule, changed only for another rule, root error and changed for a migrate rule, none for a borrowed rule', () => {
    expect(settingsOfID('no-fail-without-return')).toStrictEqual([
      { gate: 'root', level: 'error' },
      { gate: 'changed', level: 'error' },
    ]);
    expect(settingsOfID('migrate-pipe')).toStrictEqual([
      { gate: 'changed', level: 'error' },
      { gate: 'root', level: 'error' },
    ]);
    expect(defaultSettings(catalogueRow('no-empty'))).toStrictEqual([]);
  });

  it('[RRS-03] each repository-only row runs in this repository, each setting names a known gate, and a backlog row runs nowhere', () => {
    for (const id of REPO_ONLY_IDS) expect(settingsOfID(id).length, id).toBeGreaterThan(0);
    for (const row of CATALOGUE) {
      const settings = settingsOf(row);
      for (const setting of settings) expect(['root', 'changed'], row.id).toContain(setting.gate);
      if (row.status === 'backlog') expect(settings, row.id).toStrictEqual([]);
    }
  });

  it('[RRS-04] a recommended plugin row runs on all code at the root gate with its own severity first', () => {
    const rows = CATALOGUE.filter(
      (row) =>
        row.kind !== 'borrowed' &&
        row.status === 'built' &&
        row.id !== 'explicit-return-type' &&
        row.presets.includes('recommended'),
    );
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      const first = settingsOf(row).find((setting) => setting.gate === 'root');
      expect({ id: row.id, level: first?.level }).toStrictEqual({
        id: row.id,
        level: row.severity,
      });
    }
  });

  it("[RRS-05] a row's user presets and its repository settings are independent", () => {
    expect(rowOf('no-pipe-chains')?.presets).toContain('recommended');
    expect(settingsOfID('no-pipe-chains').length).toBeGreaterThan(0);
    expect(rowOf('kernel-boundary')?.presets).toStrictEqual([]);
    expect(settingsOfID('kernel-boundary').map((setting) => setting.gate)).toContain('changed');
  });

  it('[RRS-06] the L3 row no-conflicting-dep-names runs in no lint gate, and no-hand-rolled-cache runs at both gates at error', () => {
    expect(settingsOfID('no-conflicting-dep-names')).toStrictEqual([]);
    expect(settingsOfID('no-hand-rolled-cache')).toStrictEqual([
      { gate: 'root', level: 'error' },
      { gate: 'changed', level: 'error' },
    ]);
  });

  it('[NCB-3] the naming-convention settings hold one root error setting for the TypeScript files with the exact options, and no changed setting', () => {
    const settings = settingsOfID(NAMING_ROW);
    expect(settings[0]).toMatchObject({ gate: 'root', level: 'error' });
    expect(globsOf(settings[0]?.files)).toEqual(TYPESCRIPT_FILES);
    expect(settings[0]?.options).toEqual(NAMING_OPTIONS);
    expect(settings.filter((setting) => setting.gate === 'changed')).toHaveLength(0);
  });

  it('[NCB-4] the root ESLint blocks carry naming-convention in two blocks under its ESLint spelling, at error with the options on the TypeScript files and at off on the debt files; the changed ESLint blocks and the oxlint root blocks carry no entry for it', () => {
    const root = gateBlocks('eslint', 'root', []);
    const named = root.filter((block) => Object.keys(block.rules).includes(NAMING_RULE));
    expect(named).toHaveLength(2);
    const errorBlock = named.find((block) => block.rules[NAMING_RULE] !== 'off');
    const offBlock = named.find((block) => block.rules[NAMING_RULE] === 'off');
    const offSetting = settingsOfID(NAMING_ROW).find(
      (setting) => setting.gate === 'root' && setting.level === 'off',
    );
    expect(errorBlock?.files).toEqual(TYPESCRIPT_FILES);
    expect(errorBlock?.rules[NAMING_RULE]).toEqual(['error', ...NAMING_OPTIONS]);
    expect(globsOf(offSetting?.files).length).toBeGreaterThan(0);
    expect(offBlock?.files).toEqual(globsOf(offSetting?.files));
    expect(offBlock?.rules[NAMING_RULE]).toBe('off');
    expect(ruleNamesOf(root).filter((name) => name.endsWith(NAMING_ROW))).toHaveLength(2);
    expect(
      ruleNamesOf(gateBlocks('eslint', 'changed', [])).filter((name) => name.endsWith(NAMING_ROW)),
    ).toStrictEqual([]);
    expect(
      ruleNamesOf(gateBlocks('oxlint', 'root', [])).filter((name) => name.endsWith(NAMING_ROW)),
    ).toStrictEqual([]);
  });

  it('[NCB-6] naming-convention has exactly one rootOff setting, its reason names #3138, and it names the rename-debt scope', () => {
    const offs = settingsOfID(NAMING_ROW).filter(
      (setting) => setting.gate === 'root' && setting.level === 'off',
    );
    expect(offs).toHaveLength(1);
    expect(offs[0]?.reason ?? '').toContain('#3138');
    expect(offs[0]?.files).toStrictEqual(['rename-debt']);
  });

  it('[CR-3] the as ban is one root setting at error on every TypeScript file with the option assertionStyle never and no changed setting', () => {
    expect(settingsOfID(ASSERTION_ROW)).toEqual([
      { gate: 'root', level: 'error', files: ['ts'], options: [NEVER] },
    ]);
  });

  it('[CR-7] the root blocks of ESLint carry the as ban once under its ESLint spelling with its option, and the changed blocks carry none', () => {
    const root = gateBlocks('eslint', 'root', []);
    expect(entryOf(root, ASSERTION_RULE)).toEqual(['error', NEVER]);
    expect(ruleNamesOf(root).filter((name) => name.endsWith(ASSERTION_ROW))).toEqual([
      ASSERTION_RULE,
    ]);
    expect(
      ruleNamesOf(gateBlocks('eslint', 'changed', [])).filter((name) =>
        name.endsWith(ASSERTION_ROW),
      ),
    ).toEqual([]);
  });

  it('[RQ-13] [regression] the explicit-return-type settings keep the root error on source files (DL-379)', () => {
    const settings = settingsOfID('explicit-return-type');
    const onSource = settings.find(
      (setting) => setting.gate === 'root' && setting.files?.join() === SRC.join(),
    );
    expect(onSource?.level).toBe('error');
    expect(settings.some((setting) => setting.gate === 'root' && setting.level === 'off')).toBe(
      false,
    );
    expect(settings).toContainEqual({ gate: 'changed', level: 'error' });
    expect(settings.some((setting) => setting.gate === 'changed' && setting.level === 'off')).toBe(
      false,
    );
  });

  it('[DEN-22] the no-duplicate-error-name settings set the option on package sources only, by scope name and scope reference', () => {
    expect(
      settingsOfID('no-duplicate-error-name').filter((setting) => setting.files !== undefined),
    ).toStrictEqual([
      {
        gate: 'root',
        level: 'error',
        files: ['src'],
        options: [{ platformNames: 'all', namedErrorModules: scopeRef('named-error-modules') }],
      },
    ]);
  });

  it('[IOO-20] the no-io-outside-op settings scope the changed gate to the sources without the kernel and the synchronous reads of a lint rule, and turn it off at the root with the conversion issue', () => {
    const settings = settingsOfID('no-io-outside-op');
    expect(settings).toHaveLength(5);
    expect(settings).toContainEqual({ gate: 'changed', level: 'off' });
    expect(settings).toContainEqual({
      gate: 'changed',
      level: 'error',
      files: ['src', 'tool-package-src'],
    });
    expect(settings).toContainEqual({ gate: 'changed', level: 'off', files: ['kernel'] });
    expect(settings).toContainEqual({ gate: 'changed', level: 'off', files: ['sync-rule-reads'] });
    const off = settings.find((setting) => setting.gate === 'root');
    expect(off?.level).toBe('off');
    expect(off?.files).toBeUndefined();
    expect(off?.reason ?? '').toContain('#3130');
  });

  it('[NRP-05] no-repo-paths runs on the sources of every package with the top-level folders and the root files, at both gates', () => {
    expect(rowOf('no-repo-paths')?.presets).toStrictEqual([]);
    const options = [{ folders: scopeRef('top-level-folders'), files: scopeRef('root-files') }];
    expect(settingsOfID('no-repo-paths')).toStrictEqual([
      { gate: 'root', level: 'error', files: PACKAGE_SRC, options },
      { gate: 'changed', level: 'error', files: PACKAGE_SRC, options },
    ]);
  });

  it('[RC-18] the options of the root settings of no-empty and consistent-type-imports equal the ones of borrowed.recommended', () => {
    const noEmpty = rootOptionsOf('no-empty');
    expect(noEmpty).toStrictEqual([{ allowEmptyCatch: false }]);
    expect(noEmpty).toStrictEqual(recommendedOptionsOf('no-empty'));
    const typeImports = rootOptionsOf('consistent-type-imports');
    expect(typeImports).toStrictEqual([
      { prefer: 'type-imports', fixStyle: 'separate-type-imports' },
    ]);
    expect(typeImports).toStrictEqual(
      recommendedOptionsOf('@typescript-eslint/consistent-type-imports'),
    );
  });
});
