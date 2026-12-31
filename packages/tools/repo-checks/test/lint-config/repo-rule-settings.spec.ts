import { fail } from 'node:assert/strict';
import { describe, expect, it } from '@rstest/core';
import { CATALOGUE, rowOf } from '../../../../lint/src/catalogue.ts';
import type { CatalogueRow } from '@better-effect/lint';
import { borrowed } from '../../../../lint/src/presets/borrowed.ts';
import { REPO_ONLY_IDS } from '../../../../lint/test/support/catalogue-constants.ts';
import type { HostBlock, InternalSetting } from '@better-effect/lint/internal';
import { scopeRef } from '../../../../lint/src/repo/scopes.ts';
import { defaultSettings } from '@better-effect/tools-lint-config';
import { settingsOf, unknownSettingIDs } from '../support/repo-lint.ts';
import {
  REPO_NAMING_OPTIONS,
  RULE_OVERRIDES,
  RULE_SETTINGS,
} from '../../../../../tools/config/lint/rule-settings.ts';
import { PACKAGE_SRC, SRC } from '../../../../../tools/config/lint/scope-names.ts';
import { repoGateBlocks as gateBlocks } from './repo-scopes.ts';

const NAMING_ROW = 'naming-convention';
const NAMING_RULE = '@typescript-eslint/naming-convention';
const ASSERTION_ROW = 'consistent-type-assertions';
const ASSERTION_RULE = `@typescript-eslint/${ASSERTION_ROW}`;
const NEVER = { assertionStyle: 'never' };

const catalogueRow = (id: string): CatalogueRow => {
  const found = rowOf(id);
  if (found === undefined) fail(`the catalogue has no row ${id}`);
  return found;
};

const settingsOfID = (id: string): readonly InternalSetting[] => settingsOf(catalogueRow(id));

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

  it('[RRS-07] kernel-boundary is off at the root gate for the kernel folder and a warning for every other file', () => {
    const root = settingsOfID('kernel-boundary').filter((setting) => setting.gate === 'root');
    expect(root.map(({ level, files }) => ({ level, files }))).toStrictEqual([
      { level: 'warn', files: undefined },
      { level: 'off', files: ['kernel'] },
    ]);
  });

  it('[NCB-11] naming-convention is a warning at the root and an error on the changed files, for every TypeScript file, with the exact options', () => {
    expect(settingsOfID(NAMING_ROW)).toStrictEqual([
      {
        gate: 'root',
        level: 'warn',
        files: ['ts'],
        options: REPO_NAMING_OPTIONS,
        reason: 'warn for the repository; enforced on touched files',
      },
      { gate: 'changed', level: 'error', files: ['ts'], options: REPO_NAMING_OPTIONS },
    ]);
  });

  it('[RRS-08] no-raw-throw is an error at both gates and has no off setting', () => {
    expect(settingsOfID('no-raw-throw')).toStrictEqual([
      { gate: 'changed', level: 'error' },
      { gate: 'root', level: 'error', files: ['ts'] },
    ]);
  });

  it('[NCB-12] the root ESLint blocks carry naming-convention at warn and the changed ESLint blocks at error, both with the options; the oxlint root blocks carry no entry for it', () => {
    expect(entryOf(gateBlocks('eslint', 'root', []), NAMING_RULE)).toEqual([
      'warn',
      ...REPO_NAMING_OPTIONS,
    ]);
    expect(entryOf(gateBlocks('eslint', 'changed', []), NAMING_RULE)).toEqual([
      'error',
      ...REPO_NAMING_OPTIONS,
    ]);
    expect(
      ruleNamesOf(gateBlocks('oxlint', 'root', [])).filter((name) => name.endsWith(NAMING_ROW)),
    ).toStrictEqual([]);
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

  it('[IOO-20] the no-io-outside-op settings make it an error at both gates on the sources without the kernel', () => {
    const settings = settingsOfID('no-io-outside-op');
    expect(settings).toHaveLength(5);
    expect(settings).toContainEqual({ gate: 'changed', level: 'off' });
    expect(settings).toContainEqual({
      gate: 'changed',
      level: 'error',
      files: ['src', 'tool-package-src'],
    });
    expect(settings).toContainEqual({ gate: 'changed', level: 'off', files: ['kernel'] });
    expect(settings).toContainEqual({
      gate: 'root',
      level: 'error',
      files: ['src', 'tool-package-src'],
    });
    expect(settings).toContainEqual(
      expect.objectContaining({ gate: 'root', level: 'off', files: ['kernel'] }),
    );
  });

  it('[NRP-05] no-repo-paths runs on the sources of every package with the top-level folders and the root files, at both gates', () => {
    expect(rowOf('no-repo-paths')?.presets).toStrictEqual([]);
    const options = [{ folders: scopeRef('top-level-folders'), files: scopeRef('root-files') }];
    expect(settingsOfID('no-repo-paths')).toStrictEqual([
      { gate: 'root', level: 'error', files: PACKAGE_SRC, options },
      { gate: 'changed', level: 'error', files: PACKAGE_SRC, options },
    ]);
  });

  it('[NUP-20] no-unchecked-path is an error on all files at both gates, and it is in no user preset', () => {
    expect(settingsOfID('no-unchecked-path')).toStrictEqual([
      { gate: 'root', level: 'error' },
      { gate: 'changed', level: 'error' },
    ]);
    expect(rowOf('no-unchecked-path')?.presets).toStrictEqual([]);
  });

  it('[PZM-24] both zod rules run on every file, and prefer-zod-mini has the mini option as a warning at the root and an error on the changed files', () => {
    const settings = [
      ...settingsOfID('prefer-zod-mini'),
      ...settingsOfID('no-zod-classic-in-mini'),
    ];
    const rule = '@better-effect/prefer-zod-mini';
    const beside = '@better-effect/no-zod-classic-in-mini';
    const option = { validator: 'zod/mini' };
    expect(settings.filter((setting) => setting.level === 'off')).toStrictEqual([]);
    expect(settings.filter((setting) => setting.files !== undefined)).toStrictEqual([]);
    expect(entryOf(gateBlocks('oxlint', 'root', []), rule)).toEqual(['warn', option]);
    expect(entryOf(gateBlocks('eslint', 'changed', []), rule)).toEqual(['error', option]);
    expect(entryOf(gateBlocks('oxlint', 'root', []), beside)).toBe('error');
    expect(entryOf(gateBlocks('eslint', 'changed', []), beside)).toBe('error');
  });

  it('[NUAT-20] no-unwrap-as-throw is an error at both gates and has no off setting', () => {
    expect(settingsOfID('no-unwrap-as-throw')).toStrictEqual([
      { gate: 'changed', level: 'error' },
      { gate: 'root', level: 'error', files: ['ts'] },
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

  it('[NLC-07] airlock-needs-library-call is in no preset, warns at the root gate and is an error on changed files, with the border scope', () => {
    expect(rowOf('airlock-needs-library-call')?.presets).toStrictEqual([]);
    const options = [{ airlockDirs: scopeRef('tools-border') }];
    const reason = 'warn for the repository; enforced on touched files';
    expect(settingsOfID('airlock-needs-library-call')).toStrictEqual([
      { gate: 'changed', level: 'error' },
      { gate: 'root', level: 'warn', options, reason },
      { gate: 'changed', level: 'error', options },
    ]);
  });

  it('[GBD-19] no-generic-airlock is in no preset, warns at the root gate and is an error on changed files, with the border scope', () => {
    expect(rowOf('no-generic-airlock')?.presets).toStrictEqual([]);
    const options = [
      { airlockDirs: scopeRef('tools-border'), airlockModules: scopeRef('airlock-modules') },
    ];
    const reason = 'warn for the repository; enforced on touched files';
    expect(settingsOfID('no-generic-airlock')).toStrictEqual([
      { gate: 'changed', level: 'error' },
      { gate: 'root', level: 'warn', options, reason },
      { gate: 'changed', level: 'error', options },
    ]);
  });
});
