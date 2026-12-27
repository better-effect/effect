import { fail } from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from '@rstest/core';
import { ESLint } from 'eslint';
import type { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import local from '../../lint-local/local.plugin.ts';
import { REPO_NAMING_OPTIONS } from '../../config/lint/rule-settings.ts';
import { changedBlocks, changedSet } from '../changed-lint-rules.ts';
import type { RepoRow } from '../changed-lint-rules.ts';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const BASELINE_FILE = path.join(import.meta.dirname, 'fixtures/changed-lint-baseline.json');
const LINT_ENTRY = path.join(ROOT, 'packages/lint/src/lint.plugin.ts');
const CASE_TIMEOUT_MS = 120_000;
const UNNAMED_FILE = 'docs/readme.md';
const BASELINE_PATH = 'tools/scripts/test/fixtures/changed-lint-baseline.json';
const DIGEST_LENGTH = 16;
const SAMPLES: readonly string[] = [
  'packages/core/src/index.ts',
  'packages/kernel/src/airlock.ts',
  'packages/cli/src/index.ts',
  'packages/lint/src/rules/no-comments.ts',
  'packages/wire/src/wire.ts',
  'packages/test/src/index.ts',
  'packages/core/test/types.spec.ts',
  'packages/kernel/test/airlock.spec.ts',
  'packages/cache/test/memo.spec.ts',
  'tools/scripts/changed-lint.ts',
  'tools/scripts/test/changed-lint.spec.ts',
  'packages/kernel/src/fake-clock.ts',
];
const HOST: Linter.Config = {
  files: ['**/*.ts', '**/*.md'],
  plugins: { '@typescript-eslint': tseslint.plugin },
  languageOptions: { parser: tseslint.parser },
};

function isPlugin(value: unknown): value is ESLint.Plugin {
  return typeof value === 'object' && value !== null && 'rules' in value;
}

async function exportOf(file: string, name: string): Promise<unknown> {
  const loaded: unknown = await import(pathToFileURL(file).href);
  const found: unknown = Reflect.get(Object(loaded), name);
  return found;
}

async function setOf(rows: readonly RepoRow[]): Promise<readonly Linter.Config[]> {
  const ours = await exportOf(LINT_ENTRY, 'default');
  if (!isPlugin(ours) || !isPlugin(local)) return fail('the rule plugins did not load');
  return changedSet({ ours, local, blocks: await changedBlocks(rows) });
}

async function effectiveRules(
  set: readonly Linter.Config[],
  file: string,
): Promise<readonly (readonly [string, unknown])[]> {
  const eslint = new ESLint({
    cwd: ROOT,
    overrideConfigFile: true,
    overrideConfig: [HOST, ...set],
  });
  const config: unknown = await eslint.calculateConfigForFile(path.join(ROOT, file));
  const rules: unknown = Reflect.get(Object(config), 'rules');
  return typeof rules === 'object' && rules !== null ? Object.entries(rules) : [];
}

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value)
      .toSorted(([left], [right]) => left.localeCompare(right))
      .map(([key, held]) => [key, canonical(held)]),
  );
}

function isOn([, entry]: readonly [string, unknown]): boolean {
  return !Array.isArray(entry) || Reflect.get(entry, 0) !== 0;
}

function digestOf(settings: readonly unknown[]): string {
  return createHash('sha256')
    .update(JSON.stringify(canonical(settings)))
    .digest('hex')
    .slice(0, DIGEST_LENGTH);
}

function rowsOf(
  samples: readonly (readonly (readonly [string, unknown])[])[],
): ReadonlyMap<string, string> {
  const active = samples.map((rules) => new Map(rules.filter(isOn)));
  const names = [...new Set(active.flatMap((rules) => [...rules.keys()]))].toSorted();
  return new Map(
    names.map((name) => [name, digestOf(active.map((rules) => rules.get(name) ?? null))]),
  );
}

function savedRows(): ReadonlyMap<string, unknown> {
  const parsed: unknown = JSON.parse(readFileSync(BASELINE_FILE, 'utf8'));
  const rules: unknown = Reflect.get(Object(parsed), 'rules');
  return typeof rules === 'object' && rules !== null ? new Map(Object.entries(rules)) : new Map();
}

function staleRows(
  measured: ReadonlyMap<string, string>,
  saved: ReadonlyMap<string, unknown>,
): readonly string[] {
  const changed = [...measured]
    .filter(([name, digest]) => saved.get(name) !== digest)
    .map(([name, digest]) => `put the line "${name}": "${digest}"`);
  const gone = [...saved.keys()]
    .filter((name) => !measured.has(name))
    .map((name) => `remove the line "${name}"`);
  return [...changed, ...gone].map((step) => `${BASELINE_PATH}: ${step}`);
}

describe('[changed-lint-baseline][DL-224] the generated set keeps the effective rules', () => {
  it(
    '[CLB-1][regression] each rule of the changed-file set has its saved row, over all sample files',
    async () => {
      const set = await setOf([]);
      const samples = await Promise.all(SAMPLES.map(async (file) => effectiveRules(set, file)));
      expect(staleRows(rowsOf(samples), savedRows())).toStrictEqual([]);
    },
    CASE_TIMEOUT_MS,
  );

  it('[CLB-2][regression] a changed level or option changes the row of that rule only, and the order of the rules changes nothing', () => {
    const base = rowsOf([
      [
        ['alpha', [2]],
        ['beta', [1, { max: 8, min: 1 }]],
      ],
    ]);
    expect(
      rowsOf([
        [
          ['beta', [1, { min: 1, max: 8 }]],
          ['alpha', [2]],
          ['gamma', [0]],
        ],
      ]),
    ).toStrictEqual(base);
    const level = rowsOf([
      [
        ['alpha', [1]],
        ['beta', [1, { max: 8, min: 1 }]],
      ],
    ]);
    expect(level.get('alpha')).not.toBe(base.get('alpha'));
    expect(level.get('beta')).toBe(base.get('beta'));
    const option = rowsOf([
      [
        ['alpha', [2]],
        ['beta', [1, { max: 9, min: 1 }]],
      ],
    ]);
    expect(option.get('alpha')).toBe(base.get('alpha'));
    expect(option.get('beta')).not.toBe(base.get('beta'));
  });

  it('[CLB-11] a rule that one sample file loses changes the row of that rule', () => {
    const both = rowsOf([[['alpha', [2]]], [['alpha', [2]]]]);
    const first = rowsOf([[['alpha', [2]]], []]);
    const second = rowsOf([[], [['alpha', [2]]]]);
    expect(new Set([both.get('alpha'), first.get('alpha'), second.get('alpha')]).size).toBe(3);
    expect(rowsOf([[['alpha', [0]]], []]).size).toBe(0);
  });

  it(
    '[CLB-3] a file that no block names gets only the rules of the blocks without files',
    async () => {
      const everywhere = (await changedBlocks([]))
        .filter((block) => block.files === undefined)
        .flatMap((block) => Object.entries(block.rules))
        .filter(([, entry]) => entry !== 'off')
        .map(([name]) => name);
      const rules = await effectiveRules(await setOf([]), UNNAMED_FILE);
      expect(everywhere.length).toBeGreaterThan(0);
      expect(
        rules
          .filter(isOn)
          .map(([name]) => name)
          .toSorted(),
      ).toStrictEqual([...new Set(everywhere)].toSorted());
    },
    CASE_TIMEOUT_MS,
  );

  it(
    '[CLB-4] the repository naming setting checks our declarations for initialisms and leaves the keys of object literals and types alone',
    async () => {
      const eslint = new ESLint({
        cwd: ROOT,
        overrideConfigFile: true,
        overrideConfig: [
          {
            ...HOST,
            languageOptions: {
              parser: tseslint.parser,
              parserOptions: { projectService: true, tsconfigRootDir: ROOT },
            },
            rules: { '@typescript-eslint/naming-convention': ['error', ...REPO_NAMING_OPTIONS] },
          },
        ],
      });
      const text = [
        'export const keys = { baseUrl: ".", isError: true };',
        'export interface Options { readonly baseUrl: string; readonly isError: boolean }',
        'export const baseUrl = ".";',
        'export function readJson(): void {}',
        '',
      ].join('\n');
      const [result] = await eslint.lintText(text, {
        filePath: path.join(ROOT, 'tools/scripts/test/changed-lint-baseline.spec.ts'),
      });
      const named = (result?.messages ?? []).map((message) => message.message);
      expect(named).toHaveLength(2);
      expect(named[0]).toMatch(/^Variable name `baseUrl` must not match/u);
      expect(named[1]).toMatch(/^Function name `readJson` must not match/u);
    },
    CASE_TIMEOUT_MS,
  );

  it('[CLB-10] a stale, a missing and a left-over row each name the line to change, and current rows say nothing', () => {
    const measured = new Map([
      ['alpha', 'new'],
      ['beta', 'same'],
      ['delta', 'added'],
    ]);
    expect(staleRows(measured, new Map(measured))).toStrictEqual([]);
    const saved = new Map([
      ['alpha', 'old'],
      ['beta', 'same'],
      ['gamma', 'gone'],
    ]);
    expect(staleRows(measured, saved)).toStrictEqual([
      'tools/scripts/test/fixtures/changed-lint-baseline.json: put the line "alpha": "new"',
      'tools/scripts/test/fixtures/changed-lint-baseline.json: put the line "delta": "added"',
      'tools/scripts/test/fixtures/changed-lint-baseline.json: remove the line "gamma"',
    ]);
  });
});
