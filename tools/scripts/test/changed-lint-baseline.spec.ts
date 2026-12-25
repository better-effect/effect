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
const MEASURE_COMMAND =
  'cd tools && node ../node_modules/@rstest/core/bin/rstest.js run scripts/test/changed-lint-baseline.spec.ts';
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

function fingerprint(rules: readonly (readonly [string, unknown])[]): object {
  const kept = rules.filter(isOn).toSorted(([left], [right]) => left.localeCompare(right));
  const digest = createHash('sha256')
    .update(JSON.stringify(canonical(kept)))
    .digest('hex');
  return { count: kept.length, digest };
}

function expectedFor(file: string): unknown {
  const parsed: unknown = JSON.parse(readFileSync(BASELINE_FILE, 'utf8'));
  const found: unknown = Reflect.get(Object(Reflect.get(Object(parsed), 'changed')), file);
  return found;
}

function staleEntry(file: string, measured: object, saved: unknown): readonly string[] {
  const found = JSON.stringify(canonical(measured));
  if (found === JSON.stringify(canonical(saved))) return [];
  return [
    `${file}: the changed-lint baseline is out of date. Re-measure it with: ${MEASURE_COMMAND}. Then put ${found} in ${BASELINE_PATH}`,
  ];
}

describe('[changed-lint-baseline][DL-224] the generated set keeps the effective rules', () => {
  for (const file of SAMPLES) {
    it(
      `[CLB-1][regression] the changed-file rules of ${file} equal the rules of the old set`,
      async () => {
        const set = await setOf([]);
        const measured = fingerprint(await effectiveRules(set, file));
        expect(staleEntry(file, measured, expectedFor(file))).toStrictEqual([]);
      },
      CASE_TIMEOUT_MS,
    );
  }

  it('[CLB-2][regression] a changed level or option changes the digest and the order of the rules does not', () => {
    const base = fingerprint([
      ['alpha', [2]],
      ['beta', [1, { max: 8, min: 1 }]],
    ]);
    expect(
      fingerprint([
        ['beta', [1, { min: 1, max: 8 }]],
        ['alpha', [2]],
        ['gamma', [0]],
      ]),
    ).toStrictEqual(base);
    expect(
      fingerprint([
        ['alpha', [1]],
        ['beta', [1, { max: 8, min: 1 }]],
      ]),
    ).not.toStrictEqual(base);
    expect(
      fingerprint([
        ['alpha', [2]],
        ['beta', [1, { max: 9, min: 1 }]],
      ]),
    ).not.toStrictEqual(base);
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

  it('[CLB-10] a stale entry says to re-measure the fixture and names the command, and a current entry says nothing', () => {
    const measured = { count: 2, digest: 'new' };
    expect(staleEntry('a.ts', measured, { digest: 'new', count: 2 })).toStrictEqual([]);
    for (const saved of [{ count: 1, digest: 'old' }, undefined]) {
      expect(staleEntry('a.ts', measured, saved)).toStrictEqual([
        'a.ts: the changed-lint baseline is out of date. Re-measure it with: cd tools && node ../node_modules/@rstest/core/bin/rstest.js run scripts/test/changed-lint-baseline.spec.ts. Then put {"count":2,"digest":"new"} in tools/scripts/test/fixtures/changed-lint-baseline.json',
      ]);
    }
  });
});
