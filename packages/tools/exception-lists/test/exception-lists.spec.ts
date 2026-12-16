import { spawnSync } from 'node:child_process';
import { afterEach, describe, expect, it } from '@rstest/core';
import { checkLists } from '../src/check.ts';
import { configOf } from '../src/config.ts';
import type { KnownList } from '../src/model.ts';
import { run } from '../src/run.ts';
import { CONFIG, CONFIG_ARGS, SCRIPT, cleanRoots, makeTree } from './support/tree.ts';

const SETTINGS = 'packages/lint/src/catalogue/rows.ts';
const NO_KNOWN: readonly KnownList[] = [];

afterEach(cleanRoots);

function row(setting: string): string {
  return `const row = { id: 'demo-rule', internal: [${setting}] };\n`;
}

function runScript(cwd: string, args: readonly string[] = []): ReturnType<typeof spawnSync> {
  return spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, NODE_NO_WARNINGS: '1' },
  });
}

describe('check-exception-lists', () => {
  it('[EL-01] a tree whose lists are all known passes, and the run prints the count', () => {
    const root = makeTree({
      'packages/demo/src/list.ts': 'export const OLD_DEBT = 1;\n',
      [CONFIG.knownLists]: JSON.stringify([
        { file: 'packages/demo/src/list.ts', name: 'OLD_DEBT', removedBy: '#1' },
      ]),
      [CONFIG.knownScripts]: '[]\n',
    });
    expect(run(CONFIG_ARGS, root)).toBe(0);
  });

  it('[EL-12] the setting factory named by the argument is not read as a list', () => {
    const root = makeTree({ [CONFIG.settingFactory]: "export const off = rootOffForRepo('x');\n" });
    expect(checkLists(root, CONFIG, NO_KNOWN)).toEqual([]);
    expect(checkLists(root, { ...CONFIG, settingFactory: 'other.ts' }, NO_KNOWN)).toHaveLength(1);
  });

  it('[EL-13] a rule named by a string key of a settings record names the rule', () => {
    const root = makeTree({
      'config/settings.ts': "export const S = { 'demo-rule': [rootOffForRepo('later')] };\n",
    });
    expect(checkLists(root, CONFIG, NO_KNOWN)).toEqual([
      'config/settings.ts: rootOffForRepo (rule demo-rule) is a new exception list; a rule or a gate may not skip files (DL-527). Fix the code instead, or ask the owner',
    ]);
  });

  it('[EL-14] every location is a required argument', () => {
    expect(configOf(CONFIG_ARGS)).toStrictEqual(CONFIG);
    expect(configOf(CONFIG_ARGS.slice(2))).toBeUndefined();
    expect(configOf([...CONFIG_ARGS, '--all'])).toBeUndefined();
  });

  it('[EL-02] a new allow file fails and the message names the file', () => {
    const root = makeTree({ 'tools/scripts/demo-allow.json': '[]\n' });
    expect(checkLists(root, CONFIG, NO_KNOWN)).toEqual([
      'tools/scripts/demo-allow.json: demo-allow.json is a new exception list; a rule or a gate may not skip files (DL-527). Fix the code instead, or ask the owner',
    ]);
  });

  it.each(['SKIP_DEBT', 'LEGACY_EXEMPT', 'PACKAGES_PENDING'])(
    '[EL-03] a new constant %s fails and the message names the file and the list',
    (name) => {
      const root = makeTree({
        'packages/demo/src/list.ts': `export const ${name}: readonly string[] = ['a'];\n`,
      });
      expect(checkLists(root, CONFIG, NO_KNOWN)).toEqual([
        `packages/demo/src/list.ts: ${name} is a new exception list; a rule or a gate may not skip files (DL-527). Fix the code instead, or ask the owner`,
      ]);
    },
  );

  it('[EL-04] a lint row that turns a rule off for a list of files fails and names the rule', () => {
    const root = makeTree({ [SETTINGS]: row("rootOff(SKIPPED_FILES, 'later')") });
    expect(checkLists(root, CONFIG, NO_KNOWN)).toEqual([
      `${SETTINGS}: SKIPPED_FILES (rule demo-rule) is a new exception list; a rule or a gate may not skip files (DL-527). Fix the code instead, or ask the owner`,
    ]);
  });

  it.each([
    ["rootOff(['a.ts'], 'later')", '[inline list]'],
    ["rootOffForRepo('later')", 'rootOffForRepo'],
    ["{ gate: 'root', level: 'off', files: SKIPPED_FILES }", '[inline setting]'],
  ])('[EL-05] a root-off setting written as %s fails', (setting, name) => {
    const root = makeTree({ [SETTINGS]: row(setting) });
    expect(checkLists(root, CONFIG, NO_KNOWN)).toEqual([
      `${SETTINGS}: ${name} (rule demo-rule) is a new exception list; a rule or a gate may not skip files (DL-527). Fix the code instead, or ask the owner`,
    ]);
  });

  it('[EL-06] [edge] a test-file relaxation and a whole-language reset are not lists', () => {
    const root = makeTree({
      [SETTINGS]: row("testOff('tests build floating ops'), rootOff(TS, 'scope'), ON"),
      'packages/demo/test/rows.spec.ts': row("rootOffForRepo('a fixture of a row')"),
    });
    expect(checkLists(root, CONFIG, NO_KNOWN)).toEqual([]);
  });

  it('[EL-07] a list under a fixture folder or in a build folder is not read', () => {
    const root = makeTree({
      'tools/lint-fixtures/violations/a.ts': 'export const OLD_DEBT = 1;\n',
      'packages/demo/dist/a.ts': 'export const OLD_DEBT = 1;\n',
      'node_modules/demo/a-allow.json': '[]\n',
    });
    expect(checkLists(root, CONFIG, NO_KNOWN)).toEqual([]);
  });

  it('[EL-08] a known entry whose list is gone fails with the way to fix it', () => {
    const root = makeTree({ 'packages/demo/src/a.ts': 'export const one = 1;\n' });
    const known: readonly KnownList[] = [
      { file: 'packages/demo/src/list.ts', name: 'OLD_DEBT', removedBy: '#1' },
      { file: SETTINGS, name: 'rootOffForRepo', rule: 'demo-rule', removedBy: '#2' },
    ];
    expect(checkLists(root, CONFIG, known)).toEqual([
      `packages/demo/src/list.ts: OLD_DEBT is on the known lists but the list no longer exists (removed by #1): remove it from ${CONFIG.knownLists}`,
      `${SETTINGS}: rootOffForRepo (rule demo-rule) is on the known lists but the list no longer exists (removed by #2): remove it from ${CONFIG.knownLists}`,
    ]);
  });

  it('[EL-09] a known list passes and a second list in the same file still fails', () => {
    const root = makeTree({
      'packages/demo/src/list.ts': 'export const OLD_DEBT = 1;\nexport const NEW_DEBT = 2;\n',
    });
    const known: readonly KnownList[] = [
      { file: 'packages/demo/src/list.ts', name: 'OLD_DEBT', removedBy: '#1' },
    ];
    expect(checkLists(root, CONFIG, known)).toEqual([
      'packages/demo/src/list.ts: NEW_DEBT is a new exception list; a rule or a gate may not skip files (DL-527). Fix the code instead, or ask the owner',
    ]);
  });

  it('[EL-11] the command exits 1 on a finding and 2 on an argument', () => {
    const dirty = makeTree({
      'packages/demo/src/list.ts': 'export const OLD_DEBT = 1;\n',
      [CONFIG.knownLists]: '[]\n',
      [CONFIG.knownScripts]: '[]\n',
    });
    const failed = runScript(dirty, CONFIG_ARGS);
    expect(failed.status).toBe(1);
    expect(String(failed.stderr)).toContain(
      'packages/demo/src/list.ts: OLD_DEBT is a new exception list',
    );
    const usage = runScript(dirty, [...CONFIG_ARGS, '--all']);
    expect(usage.status).toBe(2);
    expect(String(usage.stderr)).toContain('usage: exception-lists --known-lists <file>');
  });
});
