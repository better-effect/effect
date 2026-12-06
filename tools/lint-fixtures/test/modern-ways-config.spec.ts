import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from '@rstest/core';
import { parseJson } from '../../scripts/airlocks/script-io.ts';
import { runLintHost } from '../../scripts/lint-host-run.ts';

const repoRoot = path.resolve(import.meta.dirname, '../../..');
const fixturesRoot = path.join(repoRoot, 'tools/lint-fixtures');

const RSLINT_RULES: Readonly<Record<string, unknown>> = {
  'unicorn/catch-error-name': ['error', { name: 'error' }],
  'unicorn/prefer-structured-clone': 'error',
  'unicorn/prefer-node-protocol': 'error',
  'unicorn/filename-case': ['error', { case: 'kebabCase' }],
  'promise/prefer-await-to-then': 'error',
  'promise/param-names': 'error',
  'promise/no-nesting': 'error',
  'promise/no-return-wrap': 'error',
};
const OXLINT_RULES: readonly string[] = [
  'unicorn/no-array-for-each',
  'unicorn/no-array-reduce',
  'unicorn/prefer-at',
  'unicorn/prefer-string-replace-all',
  'unicorn/prefer-module',
];
const THEN_RULE = 'promise/prefer-await-to-then';
const TEST_FILES: readonly string[] = ['**/test/**', '**/*.spec.ts'];
const THEN_EXCEPTIONS: readonly string[] = [
  'packages/kernel/src/internal/invoke.ts',
  'packages/kernel/src/internal/join.ts',
  'packages/kernel/src/op.ts',
  'packages/kernel/src/scope.ts',
  'packages/wire/src/wire.ts',
  'packages/schema/src/internal.ts',
  'packages/cli/src/main.ts',
  'packages/cli/src/node-ports.ts',
  'packages/cli/src/codemod.ts',
  'tools/scripts/runtime-smoke-probe.ts',
];
const GLOB_CHARACTERS: readonly string[] = ['*', '?', '[', '{'];
const SCRATCH_FILE = 'sample.ts';
const SCRATCH_TSCONFIG = JSON.stringify({
  compilerOptions: {
    strict: true,
    module: 'esnext',
    target: 'es2022',
    moduleResolution: 'bundler',
    noEmit: true,
  },
  include: ['*.ts'],
});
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

const asList = (value: unknown): readonly unknown[] => {
  if (!Array.isArray(value)) {
    return [];
  }
  const list: readonly unknown[] = value;
  return list;
};

const rulesOf = (block: Record<string, unknown>): Record<string, unknown> => {
  const rules = block['rules'];
  return isRecord(rules) ? rules : {};
};

const loadRslintBlocks = async (): Promise<readonly Record<string, unknown>[]> => {
  const loaded: unknown = await import(pathToFileURL(path.join(repoRoot, 'rslint.config.ts')).href);
  return asList(isRecord(loaded) ? loaded['default'] : undefined).filter(isRecord);
};

const loadOxlintBlocks = async (): Promise<readonly Record<string, unknown>[]> => {
  const text = readFileSync(path.join(repoRoot, '.oxlintrc.json'), 'utf8');
  const parsed = await parseJson(text, 'oxlint config');
  const config = parsed.kind === 'ok' && isRecord(parsed.value) ? parsed.value : {};
  return [config, ...asList(config['overrides']).filter(isRecord)];
};

const sameList = (value: unknown, expected: readonly string[]): boolean => {
  const list = asList(value);
  return list.length === expected.length && expected.every((entry, index) => list[index] === entry);
};

const isExactFile = (entry: unknown): boolean =>
  typeof entry === 'string' &&
  !GLOB_CHARACTERS.some((character) => entry.includes(character)) &&
  statSync(path.join(repoRoot, entry), { throwIfNoEntry: false })?.isFile() === true;

const fixedCopy = (source: string): string => {
  const directory = mkdtempSync(path.join(tmpdir(), 'modern-ways-'));
  try {
    writeFileSync(path.join(directory, 'tsconfig.json'), SCRATCH_TSCONFIG);
    const file = path.join(directory, SCRATCH_FILE);
    writeFileSync(file, source);
    runLintHost({
      bin: path.join(repoRoot, 'node_modules/.bin/rslint'),
      args: ['--config', path.join(repoRoot, 'rslint.config.ts'), '--fix', file],
      cwd: repoRoot,
      label: 'rslint --fix catch name',
    });
    return readFileSync(file, 'utf8');
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
};

describe('modern-way rules in the root configs', () => {
  it('[MW-01] the rslint config holds the eight unicorn and promise rules at error with their options', async () => {
    const blocks = await loadRslintBlocks();
    for (const [rule, entry] of Object.entries(RSLINT_RULES)) {
      const holders = blocks.filter(
        (block) => rule in rulesOf(block) && rulesOf(block)[rule] !== 'off',
      );
      expect({ rule, holders: holders.length }).toEqual({ rule, holders: 1 });
      expect({ rule, entry: rulesOf(holders[0] ?? {})[rule] }).toEqual({ rule, entry });
      const plugins = asList(holders[0]?.['plugins']);
      expect(plugins).toContain(rule.split('/')[0]);
    }
  });

  it('[MW-02] the oxlint config holds the five oxlint rules at error', async () => {
    const blocks = await loadOxlintBlocks();
    const entries = blocks.flatMap((block) => Object.entries(rulesOf(block)));
    for (const rule of OXLINT_RULES) {
      expect({
        rule,
        values: entries.filter(([id]) => id === rule).map(([, value]) => value),
      }).toEqual({ rule, values: ['error'] });
    }
  });

  it('[MW-03] the then exception block lists exactly the ten plumbing files, each existing, none a glob', async () => {
    const blocks = await loadRslintBlocks();
    const offBlocks = blocks.filter((block) => rulesOf(block)[THEN_RULE] === 'off');
    const exception = offBlocks.filter((block) => !sameList(block['files'], TEST_FILES));
    expect(exception.length).toBe(1);
    const listed = asList(exception[0]?.['files']);
    expect([...listed].toSorted()).toEqual([...THEN_EXCEPTIONS].toSorted());
    expect(listed.filter((entry) => !isExactFile(entry))).toEqual([]);
  });

  it('[MW-04] the test block turns promise/prefer-await-to-then off', async () => {
    const blocks = await loadRslintBlocks();
    const testBlocks = blocks.filter((block) => sameList(block['files'], TEST_FILES));
    expect(testBlocks.length).toBe(1);
    expect(rulesOf(testBlocks[0] ?? {})[THEN_RULE]).toBe('off');
  });

  it('[MW-05] [regression] no rule is enabled in both oxlint and rslint', async () => {
    const rslintIds = (await loadRslintBlocks()).flatMap((block) =>
      Object.entries(rulesOf(block))
        .filter(([, value]) => value !== 'off')
        .map(([id]) => id),
    );
    const oxlintIds = (await loadOxlintBlocks()).flatMap((block) =>
      Object.entries(rulesOf(block))
        .filter(([, value]) => value !== 'off')
        .map(([id]) => id),
    );
    expect(oxlintIds.length).toBeGreaterThan(0);
    const both = oxlintIds.filter(
      (id) => (id.startsWith('unicorn/') || id.startsWith('promise/')) && rslintIds.includes(id),
    );
    expect(both).toEqual([]);
  });

  it('[MW-06] rslint --fix renames a catch parameter to error and leaves a correct one unchanged', () => {
    const fixed = fixedCopy(
      readFileSync(path.join(fixturesRoot, 'violations/catch-name.ts'), 'utf8'),
    );
    expect(fixed).toBe(CATCH_FIXED);
    expect(fixedCopy(CATCH_FIXED)).toBe(CATCH_FIXED);
  });
});
