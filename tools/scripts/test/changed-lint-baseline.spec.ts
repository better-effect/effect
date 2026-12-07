import { fail } from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { execPath } from 'node:process';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from '@rstest/core';
import { ESLint } from 'eslint';
import type { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import local from '../../lint-local/plugin.ts';
import { changedSet, promiseAsyncSet, repoRows } from '../changed-lint-rules.ts';
import type { ChangedBlock, RepoRow } from '../changed-lint-rules.ts';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const BASELINE_FILE = path.join(import.meta.dirname, 'fixtures/changed-lint-baseline.json');
const LINT_ENTRY = path.join(ROOT, 'packages/lint/src/index.ts');
const BLOCKS_ENTRY = path.join(ROOT, 'packages/lint/src/repo/changed-blocks.ts');
const PROBE = path.join(import.meta.dirname, 'support/full-set-findings.ts');
const SOURCE_CONDITION = '--conditions=@better-effect/source';
const CASE_TIMEOUT_MS = 120_000;
const PROCESS_TIMEOUT_MS = 240_000;
const LISTED_SAMPLE = 'packages/core/src/all.ts';
const UNNAMED_FILE = 'docs/readme.md';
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

type BlockBuilder = (rows: readonly RepoRow[]) => readonly ChangedBlock[];

function isBlockBuilder(value: unknown): value is BlockBuilder {
  return typeof value === 'function';
}

function isPlugin(value: unknown): value is ESLint.Plugin {
  return typeof value === 'object' && value !== null && 'rules' in value;
}

async function exportOf(file: string, name: string): Promise<unknown> {
  const loaded: unknown = await import(pathToFileURL(file).href);
  const found: unknown = Reflect.get(Object(loaded), name);
  return found;
}

async function setOf(rows: readonly RepoRow[]): Promise<readonly Linter.Config[]> {
  const ours = await exportOf(LINT_ENTRY, 'plugin');
  const build = await exportOf(BLOCKS_ENTRY, 'changedBlocks');
  if (!isPlugin(ours) || !isPlugin(local) || !isBlockBuilder(build)) {
    return fail('the rule plugins or the block builder did not load');
  }
  return changedSet({ ours, local, blocks: build(rows) });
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

function expectedFor(group: 'changed' | 'listed', file: string): unknown {
  const parsed: unknown = JSON.parse(readFileSync(BASELINE_FILE, 'utf8'));
  const found: unknown = Reflect.get(Object(Reflect.get(Object(parsed), group)), file);
  return found;
}

describe('[changed-lint-baseline][DL-224] the generated set keeps the effective rules', () => {
  for (const file of SAMPLES) {
    it(
      `[CLB-1] the changed-file rules of ${file} equal the rules of the old set`,
      async () => {
        const set = [...(await setOf(repoRows())), ...promiseAsyncSet()];
        expect(fingerprint(await effectiveRules(set, file))).toEqual(expectedFor('changed', file));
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
    ).toEqual(base);
    expect(
      fingerprint([
        ['alpha', [1]],
        ['beta', [1, { max: 8, min: 1 }]],
      ]),
    ).not.toEqual(base);
    expect(
      fingerprint([
        ['alpha', [2]],
        ['beta', [1, { max: 9, min: 1 }]],
      ]),
    ).not.toEqual(base);
  });

  it(
    '[CLB-3] a file that no block names gets only the rules of the blocks without files',
    async () => {
      const build = await exportOf(BLOCKS_ENTRY, 'changedBlocks');
      if (!isBlockBuilder(build)) fail('the block builder did not load');
      const everywhere = build(repoRows())
        .filter((block) => block.files === undefined)
        .flatMap((block) => Object.entries(block.rules))
        .filter(([, entry]) => entry !== 'off')
        .map(([name]) => name);
      const rules = await effectiveRules(await setOf(repoRows()), UNNAMED_FILE);
      expect(everywhere.length).toBeGreaterThan(0);
      expect(
        rules
          .filter(isOn)
          .map(([name]) => name)
          .toSorted(),
      ).toEqual([...new Set(everywhere)].toSorted());
    },
    CASE_TIMEOUT_MS,
  );

  it(
    '[CLB-4] the listed-file rules, with no repository rows, equal the rules of the old listed set',
    async () => {
      const rules = await effectiveRules(await setOf([]), LISTED_SAMPLE);
      expect(fingerprint(rules)).toEqual(expectedFor('listed', LISTED_SAMPLE));
    },
    CASE_TIMEOUT_MS,
  );

  it(
    '[CLB-5] the hand probe prints no finding for a listed file',
    () => {
      const ran = spawnSync(execPath, [SOURCE_CONDITION, PROBE, LISTED_SAMPLE], {
        cwd: ROOT,
        encoding: 'utf8',
        timeout: PROCESS_TIMEOUT_MS,
      });
      expect({ status: ran.status, stdout: ran.stdout }).toEqual({ status: 0, stdout: '[]\n' });
    },
    PROCESS_TIMEOUT_MS,
  );
});
