import { ok } from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from '@rstest/core';
import { ESLint } from 'eslint';

type BlocksOf = (...args: readonly unknown[]) => unknown;
type Entry = readonly [id: string, options: readonly unknown[]];

const repoRoot = path.resolve(import.meta.dirname, '../../..');
const BORROWED_FILE = 'packages/lint/src/catalogue/borrowed.ts';
const SCOPES_FILE = 'tools/scripts/lint-config/scopes.ts';
const REPO_CONFIGS_FILE = 'tools/scripts/lint-config/blocks.ts';
const ESLINT_CONFIG_FILE = 'eslint.config.ts';
const CATCH_FIXTURE = 'tools/lint-fixtures/violations/catch-name.ts';
const CATCH_RULE = 'unicorn/catch-error-name';
const THEN_RULE = 'promise/prefer-await-to-then';
const PARAM_NAMES_RULE = 'promise/param-names';
const OXLINT_FOR_EACH = 'unicorn/no-array-for-each';
const TS_FILES: readonly string[] = ['**/*.ts'];
const TEST_FILES: readonly string[] = ['**/test/**', '**/*.spec.ts'];
const PARAM_NAMES_FILES: readonly string[] = ['packages/wire/test/support/async.ts'];
const PARAM_NAMES_REASON = 'temporary until #2756';
const GLOB_CHARACTERS: readonly string[] = ['*', '?', '[', '{'];
const GLOBALS: readonly string[] = ['__dirname', '__filename', 'exports', 'module', 'require'];
const ENTRIES: readonly Entry[] = [
  ['unicorn/no-for-each', []],
  ['unicorn/no-array-reduce', []],
  ['unicorn/prefer-at', []],
  ['unicorn/prefer-string-replace-all', []],
  ['unicorn/prefer-module', []],
  [CATCH_RULE, [{ name: 'error' }]],
  ['unicorn/prefer-structured-clone', []],
  ['unicorn/prefer-node-protocol', []],
  ['unicorn/filename-case', [{ case: 'kebabCase' }]],
  [THEN_RULE, []],
  [PARAM_NAMES_RULE, []],
  ['promise/no-nesting', []],
  ['promise/no-return-wrap', []],
];
const IDS: readonly string[] = ENTRIES.map(([id]) => id);
const CATCH_FIXED = [
  'export const attempt = (run: () => number): string => {',
  '  try {',
  '    return String(run());',
  '  } catch (error) {',
  '    return String(error);',
  '  }',
  '};',
  '',
].join('\n');

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isBlocksOf = (value: unknown): value is BlocksOf => typeof value === 'function';

const asList = (value: unknown): readonly unknown[] => {
  if (!Array.isArray(value)) {
    return [];
  }
  const list: readonly unknown[] = value;
  return list;
};

const moduleAt = async (file: string): Promise<Record<string, unknown>> => {
  const loaded: unknown = await import(pathToFileURL(path.join(repoRoot, file)).href);
  return isRecord(loaded) ? loaded : {};
};

const rulesOf = (block: Record<string, unknown>): Record<string, unknown> => {
  const rules = block['rules'];
  return isRecord(rules) ? rules : {};
};

const globsOf = (scopes: unknown, files: unknown): unknown =>
  files === undefined
    ? undefined
    : asList(files).flatMap((name) =>
        asList(isRecord(scopes) && typeof name === 'string' ? scopes[name] : undefined),
      );

const resolved = (scopes: unknown, row: Record<string, unknown>): Record<string, unknown> => ({
  ...row,
  internal: asList(row['internal'])
    .filter(isRecord)
    .map((setting) =>
      setting['files'] === undefined
        ? setting
        : { ...setting, files: globsOf(scopes, setting['files']) },
    ),
});

const rowsOf = async (): Promise<readonly Record<string, unknown>[]> => {
  const scopes = (await moduleAt(SCOPES_FILE))['SCOPES'];
  return asList((await moduleAt(BORROWED_FILE))['BORROWED_ROWS'])
    .filter(isRecord)
    .map((row) => resolved(scopes, row));
};

const settingsOf = (row: Record<string, unknown> | undefined): readonly Record<string, unknown>[] =>
  asList(row?.['internal']).filter(isRecord);

const offSettingsOf = async (id: string): Promise<readonly Record<string, unknown>[]> =>
  settingsOf((await rowsOf()).find((row) => row['id'] === id)).filter(
    (setting) => setting['level'] === 'off',
  );

const blocksFrom = async (
  name: string,
  ...args: readonly unknown[]
): Promise<readonly Record<string, unknown>[]> => {
  const found = (await moduleAt(REPO_CONFIGS_FILE))[name];
  ok(isBlocksOf(found), `${REPO_CONFIGS_FILE} exports no ${name} function`);
  return asList(found(...args)).filter(isRecord);
};

const sameList = (value: unknown, expected: readonly string[]): boolean => {
  const list = asList(value);
  return list.length === expected.length && expected.every((entry, index) => list[index] === entry);
};

const isExactFile = (entry: unknown): boolean =>
  typeof entry === 'string' &&
  !GLOB_CHARACTERS.some((character) => entry.includes(character)) &&
  statSync(path.join(repoRoot, entry), { throwIfNoEntry: false })?.isFile() === true;

const optionsOrNone = (options: readonly unknown[]): readonly unknown[] | undefined =>
  options.length === 0 ? undefined : options;

const catchFix = async (text: string): Promise<string | undefined> => {
  const eslint = new ESLint({
    cwd: repoRoot,
    fix: true,
    ruleFilter: ({ ruleId }) => ruleId === CATCH_RULE,
    overrideConfig: { languageOptions: { parserOptions: { projectService: false } } },
  });
  const [result] = await eslint.lintText(text, { filePath: path.join(repoRoot, CATCH_FIXTURE) });
  return result?.output;
};

describe('modern-way rules in the root configs', () => {
  it('[MW-01] the borrowed rows own each unicorn and promise rule in eslint only, at error for typescript files with their options', async () => {
    const rows = await rowsOf();
    const found = IDS.map((id) => {
      const matching = rows.filter((row) => row['id'] === id);
      const roots = settingsOf(matching[0]).filter((setting) => setting['level'] === 'error');
      return {
        id,
        rows: matching.length,
        host: matching[0]?.['host'],
        roots: roots.map((setting) => [setting['gate'], setting['files'], setting['options']]),
      };
    });
    expect(found).toStrictEqual(
      ENTRIES.map(([id, options]) => ({
        id,
        rows: 1,
        host: ['eslint'],
        roots: [['root', TS_FILES, optionsOrNone(options)]],
      })),
    );
  });

  it('[MW-02] the root eslint blocks hold the 13 rules at error with their options', async () => {
    const blocks = await blocksFrom('rootBlocks', 'eslint');
    const found = ENTRIES.map(([id]) => ({
      id,
      holders: blocks
        .filter((block) => id in rulesOf(block) && rulesOf(block)[id] !== 'off')
        .map((block) => [block['files'], rulesOf(block)[id]]),
    }));
    expect(found).toStrictEqual(
      ENTRIES.map(([id, options]) => ({
        id,
        holders: [[TS_FILES, options.length === 0 ? 'error' : ['error', ...options]]],
      })),
    );
  });

  it('[MW-03] promise/prefer-await-to-then is off only for test files, with a reason', async () => {
    const offs = await offSettingsOf(THEN_RULE);
    expect(offs).toHaveLength(1);
    expect(offs[0]?.['gate']).toBe('root');
    expect(offs[0]?.['files']).toStrictEqual(TEST_FILES);
    expect(typeof offs[0]?.['reason']).toBe('string');
    expect(String(offs[0]?.['reason']).length).toBeGreaterThan(0);
  });

  it('[MW-04] promise/param-names is off for exactly one existing file, with the follow-up as reason', async () => {
    const offs = await offSettingsOf(PARAM_NAMES_RULE);
    expect(offs).toHaveLength(1);
    expect(offs[0]?.['files']).toStrictEqual(PARAM_NAMES_FILES);
    expect(asList(offs[0]?.['files']).filter((entry) => !isExactFile(entry))).toStrictEqual([]);
    expect(offs[0]?.['reason']).toBe(PARAM_NAMES_REASON);
  });

  it('[MW-05] [regression] the root oxlint blocks hold none of the 13 rules', async () => {
    const blocks = await blocksFrom('rootBlocks', 'oxlint');
    expect(blocks.length).toBeGreaterThan(0);
    const held = blocks.flatMap((block) =>
      Object.keys(rulesOf(block)).filter((id) => IDS.includes(id) || id === OXLINT_FOR_EACH),
    );
    expect(held).toStrictEqual([]);
  });

  it('[MW-06] eslint --fix renames a catch parameter to error and leaves a correct one unchanged', async () => {
    const violation = readFileSync(path.join(repoRoot, CATCH_FIXTURE), 'utf8');
    expect(await catchFix(violation)).toBe(CATCH_FIXED);
    expect(await catchFix(CATCH_FIXED)).toBeUndefined();
  });

  it('[MW-07] the eslint config declares the five CommonJS globals for typescript files', async () => {
    const blocks = asList((await moduleAt(ESLINT_CONFIG_FILE))['default']).filter(isRecord);
    const declared = blocks
      .filter((block) => sameList(block['files'], TS_FILES))
      .flatMap((block) => {
        const options = block['languageOptions'];
        const globals = isRecord(options) ? options['globals'] : undefined;
        return isRecord(globals) ? Object.keys(globals) : [];
      });
    expect(GLOBALS.filter((name) => !declared.includes(name))).toStrictEqual([]);
  });

  it('[MW-08] [regression] the changed gate holds none of the 13 rules', async () => {
    const blocks = await blocksFrom('gateBlocks', 'eslint', 'changed', []);
    expect(blocks.length).toBeGreaterThan(0);
    const held = blocks.flatMap((block) =>
      Object.keys(rulesOf(block)).filter((id) => IDS.includes(id)),
    );
    expect(held).toStrictEqual([]);
  });
});
