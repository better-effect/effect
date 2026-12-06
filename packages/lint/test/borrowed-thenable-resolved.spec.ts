import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from '@rstest/core';
import { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import { CATALOGUE, rowOf } from '../src/catalogue.ts';
import { borrowed, configs, renderOxlintPreset } from '../src/presets.ts';
import { isRecord } from '../src/kit/ast.ts';

const PACKAGE_ROOT = path.resolve(import.meta.dirname, '..');
const REPO_ROOT = path.resolve(PACKAGE_ROOT, '../..');
const PRESET_JSON = (name: string): string =>
  path.join(PACKAGE_ROOT, `presets/oxlint/${name}.json`);
const CHILD_TIMEOUT_MS = 30_000;
const CASE_TIMEOUT_MS = 90_000;

const THENABLE_ID = 'unicorn/no-thenable';
const RESOLVED_ID = 'promise/no-multiple-resolved';
const RULE_IDS: readonly string[] = [THENABLE_ID, RESOLVED_ID];
const ROW_IDS: readonly string[] = ['no-thenable', 'no-multiple-resolved'];
const OXLINT_THENABLE = 'unicorn(no-thenable)';
const OXLINT_RESOLVED = 'promise(no-multiple-resolved)';
const OXLINT_PLUGINS: readonly string[] = ['eslint', 'typescript', 'unicorn', 'oxc', 'promise'];
const USER_PRESETS: readonly string[] = ['recommended', 'strict', 'migrate-from-effect'];
const OXLINT_PRESETS = ['recommended', 'migrate-from-effect'] as const;
const TYPESCRIPT_FILES = ['**/*.ts'];

const PROBLEMS = [
  'export const result = { then(): number { return 1; } };',
  'export const twice = new Promise<number>((resolve) => {',
  '  resolve(1);',
  '  resolve(2);',
  '});',
  '',
].join('\n');
const CLEAN = [
  'export const fine = { value: 1 };',
  'export const once = new Promise<number>((resolve) => {',
  '  resolve(1);',
  '});',
  '',
].join('\n');
const SELF_IMPORT = "import './own.ts';\n";
const TSCONFIG = {
  compilerOptions: {
    strict: true,
    module: 'nodenext',
    allowImportingTsExtensions: true,
    noEmit: true,
  },
  include: ['*.ts'],
};

function inScratch<T>(files: Readonly<Record<string, string>>, use: (folder: string) => T): T {
  const folder = mkdtempSync(path.join(tmpdir(), 'be-lint-thenable-'));
  try {
    for (const [name, text] of Object.entries(files)) {
      writeFileSync(path.join(folder, name), text);
    }
    return use(folder);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

function runLinter(
  binary: 'oxlint' | 'rslint',
  args: readonly string[],
  folder: string,
): { readonly status: number | null; readonly stdout: string } {
  const child = spawnSync(path.join(REPO_ROOT, 'node_modules/.bin', binary), args, {
    cwd: folder,
    encoding: 'utf8',
    timeout: CHILD_TIMEOUT_MS,
  });
  expect(child.error, binary).toBeUndefined();
  return { status: child.status, stdout: child.stdout };
}

function oxlintCodes(stdout: string): readonly unknown[] {
  const report: unknown = JSON.parse(stdout);
  const found = isRecord(report) ? report['diagnostics'] : undefined;
  expect(Array.isArray(found), stdout).toBe(true);
  const diagnostics: readonly unknown[] = Array.isArray(found) ? found : [];
  return diagnostics.map((entry) => (isRecord(entry) ? entry['code'] : undefined));
}

function rslintRules(stdout: string): readonly unknown[] {
  return stdout
    .split('\n')
    .filter((line) => line.startsWith('{'))
    .map((line): unknown => JSON.parse(line))
    .map((entry) => (isRecord(entry) ? entry['ruleName'] : undefined));
}

function oxlintJsonOf(text: string): Readonly<Record<string, unknown>> {
  const parsed: unknown = JSON.parse(text);
  expect(isRecord(parsed)).toBe(true);
  return isRecord(parsed) ? parsed : {};
}

function rulesOf(json: Readonly<Record<string, unknown>>): Readonly<Record<string, unknown>> {
  const found = json['rules'];
  return isRecord(found) ? found : {};
}

function pluginsOf(json: Readonly<Record<string, unknown>>): readonly unknown[] {
  const found = json['plugins'];
  return Array.isArray(found) ? found : [];
}

function shipped(name: string): Readonly<Record<string, unknown>> {
  return oxlintJsonOf(readFileSync(PRESET_JSON(name), 'utf8'));
}

function isConfigList(value: unknown): value is Linter.Config[] {
  return Array.isArray(value) && value.every(isRecord);
}

function userConfig(): Linter.Config[] {
  const host = {
    files: TYPESCRIPT_FILES,
    languageOptions: { parser: tseslint.parser },
    plugins: { '@typescript-eslint': tseslint.plugin },
  };
  const entries: unknown = [host, ...configs.recommended];
  expect(isConfigList(entries)).toBe(true);
  return isConfigList(entries) ? entries : [];
}

describe('[borrowed-thenable-resolved] catalogue rows and borrowed lists', () => {
  it('[PT-01] the catalogue has built borrowed rows no-thenable and no-multiple-resolved with the agent notes', () => {
    for (const id of ROW_IDS) {
      expect(
        CATALOGUE.filter((row) => row.id === id),
        id,
      ).toHaveLength(1);
      expect(rowOf(id), id).toMatchObject({
        kind: 'borrowed',
        status: 'built',
        severity: 'error',
        needs: 'syntax',
        docRow: 'lint-and-tooling-plan §4.3',
      });
      expect(rowOf(id)?.presets, id).toEqual(USER_PRESETS);
    }
    const notes = (id: string): string =>
      Object.values(rowOf(id)?.messages ?? {})
        .flatMap((message) => [message.what, message.fix])
        .join(' ');
    expect(notes('no-thenable')).toMatch(/\bthen\b/);
    expect(notes('no-thenable')).toMatch(/rename/i);
    expect(notes('no-multiple-resolved')).toMatch(/resolve/i);
    expect(notes('no-multiple-resolved')).toMatch(/return/i);
  });

  it('[PT-02] the recommended list, the internal settings of the rows and the oxlint presets switch both rules on at error', () => {
    for (const id of RULE_IDS) {
      const entry = borrowed.recommended.find((rule) => rule.id === id);
      expect(entry?.level, id).toBe('error');
      expect(entry?.options, id).toEqual([]);
    }
    for (const id of ROW_IDS) {
      const root = rowOf(id)?.internal.filter((setting) => setting.gate === 'root') ?? [];
      expect(root.length, id).toBeGreaterThan(0);
      for (const setting of root) {
        expect(setting.level, id).toBe('error');
        expect(setting.options, id).toBeUndefined();
      }
    }
    for (const name of OXLINT_PRESETS) {
      for (const text of [readFileSync(PRESET_JSON(name), 'utf8'), renderOxlintPreset(name)]) {
        const rules = rulesOf(oxlintJsonOf(text));
        expect(rules[THENABLE_ID], name).toBe('error');
        expect(rules[RESOLVED_ID], name).toBe('error');
      }
    }
  });

  it('[PT-03] [regression] the typed preset lists neither rule', () => {
    expect(borrowed.typed.filter((rule) => RULE_IDS.includes(rule.id))).toEqual([]);
    const typedRules = configs.typed.flatMap((entry) => Object.keys(entry.rules));
    expect(typedRules.filter((id) => RULE_IDS.includes(id))).toEqual([]);
  });

  it('[PT-04] every borrowed entry of the two rows carries a non-empty note', () => {
    for (const id of RULE_IDS) {
      const entries = borrowed.recommended.filter((rule) => rule.id === id);
      expect(entries.length, id).toBeGreaterThan(0);
      for (const entry of entries) expect(entry.note.trim(), id).not.toBe('');
    }
  });
});

describe('[borrowed-thenable-resolved] the tools run both rules', () => {
  it(
    '[PT-05] oxlint reports a thenable and a double resolve with the shipped recommended preset',
    () => {
      inScratch({ 'a.ts': PROBLEMS }, (folder) => {
        const run = runLinter(
          'oxlint',
          ['-c', PRESET_JSON('recommended'), '--format=json', 'a.ts'],
          folder,
        );
        const codes = oxlintCodes(run.stdout);
        expect(codes).toContain(OXLINT_THENABLE);
        expect(codes).toContain(OXLINT_RESOLVED);
        expect(run.status).not.toBe(0);
      });
    },
    CASE_TIMEOUT_MS,
  );

  it(
    '[PT-06] rslint reports both with the exported preset array',
    () => {
      const entry = pathToFileURL(path.join(PACKAGE_ROOT, 'src/index.ts')).href;
      const files = {
        'a.ts': PROBLEMS,
        'tsconfig.json': `${JSON.stringify(TSCONFIG)}\n`,
        'rslint.config.mjs': [
          `import plugin from '${entry}';`,
          "export default [{ files: ['**/*.ts'], plugins: ['@typescript-eslint', 'unicorn', 'promise'] }, ...plugin.configs.recommended];",
          '',
        ].join('\n'),
      };
      inScratch(files, (folder) => {
        const run = runLinter('rslint', ['--format', 'jsonline', 'a.ts'], folder);
        const names = rslintRules(run.stdout);
        expect(names, run.stdout).toContain(THENABLE_ID);
        expect(names, run.stdout).toContain(RESOLVED_ID);
        expect(run.status).toBe(1);
      });
    },
    CASE_TIMEOUT_MS,
  );

  it(
    '[PT-07] [regression] a file without either problem is clean in both tools',
    () => {
      const entry = pathToFileURL(path.join(PACKAGE_ROOT, 'src/index.ts')).href;
      const files = {
        'clean.ts': CLEAN,
        'tsconfig.json': `${JSON.stringify(TSCONFIG)}\n`,
        'rslint.config.mjs': [
          `import plugin from '${entry}';`,
          "export default [{ files: ['**/*.ts'], plugins: ['@typescript-eslint', 'unicorn', 'promise'] }, ...plugin.configs.recommended];",
          '',
        ].join('\n'),
      };
      inScratch(files, (folder) => {
        const oxlint = runLinter(
          'oxlint',
          ['-c', PRESET_JSON('recommended'), '--format=json', 'clean.ts'],
          folder,
        );
        const codes = oxlintCodes(oxlint.stdout);
        expect(codes).not.toContain(OXLINT_THENABLE);
        expect(codes).not.toContain(OXLINT_RESOLVED);
        const rslint = runLinter('rslint', ['--format', 'jsonline', 'clean.ts'], folder);
        const names = rslintRules(rslint.stdout);
        expect(names).not.toContain(THENABLE_ID);
        expect(names).not.toContain(RESOLVED_ID);
      });
    },
    CASE_TIMEOUT_MS,
  );

  it('[PT-08] [regression] ESLint without the unicorn and promise plugins fails on neither rule id', () => {
    const linter = new Linter({ configType: 'flat' });
    const messages = linter.verify(PROBLEMS, userConfig(), { filename: 'a.ts' });
    expect(messages.filter((message) => message.fatal === true)).toEqual([]);
    expect(messages.filter((message) => RULE_IDS.includes(message.ruleId ?? ''))).toEqual([]);
  });

  it(
    '[PT-09] an oxlint config that extends the preset and sets its own plugins keeps them active',
    () => {
      const user = {
        extends: [PRESET_JSON('recommended')],
        plugins: ['import'],
        rules: { 'import/no-self-import': 'error' },
      };
      inScratch(
        { 'a.ts': PROBLEMS, 'own.ts': SELF_IMPORT, 'user.json': `${JSON.stringify(user)}\n` },
        (folder) => {
          const run = runLinter(
            'oxlint',
            ['-c', 'user.json', '--format=json', 'a.ts', 'own.ts'],
            folder,
          );
          const codes = oxlintCodes(run.stdout);
          expect(codes).toContain('import(no-self-import)');
          expect(codes).toContain(OXLINT_RESOLVED);
        },
      );
    },
    CASE_TIMEOUT_MS,
  );

  it('[PT-10] the oxlint presets name every plugin they need next to the base set', () => {
    for (const name of OXLINT_PRESETS) {
      for (const json of [shipped(name), oxlintJsonOf(renderOxlintPreset(name))]) {
        for (const plugin of OXLINT_PLUGINS) expect(pluginsOf(json), name).toContain(plugin);
      }
    }
  });
});
