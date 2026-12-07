import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from '@rstest/core';
import { ESLint } from 'eslint';
import type { Linter } from 'eslint';
import local from '../../lint-local/plugin.ts';
import { publicExportsOf } from '../changed-lint-public.ts';
import { fullSet } from '../changed-lint-rules.ts';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const BASELINE_FILE = path.join(import.meta.dirname, 'fixtures/changed-lint-baseline.json');
const CONFIG_FILE = path.join(ROOT, 'eslint.config.ts');
const LINT_ENTRY = path.join(ROOT, 'packages/lint/src/index.ts');
const CHANGED_BLOCKS_ENTRY = path.join(ROOT, 'packages/lint/src/repo/changed-blocks.ts');
const CASE_TIMEOUT_MS = 120_000;
const ASSERTION_SUFFIX = 'consistent-type-assertions';
const OFF_LEVELS: readonly unknown[] = [0, 'off'];
const ERROR_LEVELS: readonly unknown[] = [2, 'error'];
const SCOPED_FILES: readonly string[] = ['packages/*/src/**/*.ts'];
const ELSEWHERE_FILE = 'docs/readme.md';
const SOURCE_FILE = 'packages/core/src/a.ts';

interface Fingerprint {
  readonly count: number;
  readonly digest: string;
}

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isFingerprint = (value: unknown): value is Fingerprint =>
  isRecord(value) && typeof value['count'] === 'number' && typeof value['digest'] === 'string';

const isConfigList = (value: unknown): value is readonly Linter.Config[] =>
  Array.isArray(value) && value.every(isRecord);

const isPlugin = (value: unknown): value is ESLint.Plugin =>
  isRecord(value) && isRecord(value['rules']);

const baseline = (): ReadonlyMap<string, Fingerprint> => {
  const parsed: unknown = JSON.parse(readFileSync(BASELINE_FILE, 'utf8'));
  const entries = isRecord(parsed) ? Object.entries(parsed) : [];
  return new Map(entries.flatMap(([file, value]) => (isFingerprint(value) ? [[file, value]] : [])));
};

function normalize(
  rules: Readonly<Record<string, unknown>>,
): readonly (readonly [string, unknown])[] {
  const kept: (readonly [string, unknown])[] = [];
  for (const [name, entry] of Object.entries(rules)) {
    const parts: readonly unknown[] = Array.isArray(entry) ? entry : [entry];
    if (OFF_LEVELS.includes(parts[0]) || name.endsWith(ASSERTION_SUFFIX)) {
      continue;
    }
    const level = ERROR_LEVELS.includes(parts[0]) ? 'error' : 'warn';
    kept.push([name, parts.length > 1 ? [level, ...parts.slice(1)] : level]);
  }
  return kept.sort(([left], [right]) => left.localeCompare(right));
}

function fingerprint(rules: Readonly<Record<string, unknown>>): Fingerprint {
  const kept = normalize(rules);
  return {
    count: kept.length,
    digest: createHash('sha256').update(JSON.stringify(kept)).digest('hex'),
  };
}

async function loadList(file: string, name: string): Promise<unknown> {
  const loaded: unknown = await import(pathToFileURL(file).href);
  return isRecord(loaded) ? loaded[name] : undefined;
}

async function builtBlocks(): Promise<readonly Linter.Config[]> {
  const build = await loadList(CHANGED_BLOCKS_ENTRY, 'changedBlocks');
  const blocks: unknown = typeof build === 'function' ? Reflect.apply(build, undefined, [[]]) : [];
  return isConfigList(blocks) ? blocks : [];
}

async function effectiveRules(file: string): Promise<Readonly<Record<string, unknown>>> {
  const base = await loadList(CONFIG_FILE, 'default');
  const ours = await loadList(LINT_ENTRY, 'plugin');
  if (!isConfigList(base) || !isPlugin(ours) || !isPlugin(local)) {
    return {};
  }
  const eslint = new ESLint({
    cwd: ROOT,
    overrideConfigFile: true,
    overrideConfig: [
      ...base,
      ...fullSet({
        ours,
        local,
        blocks: await builtBlocks(),
        publicExports: publicExportsOf(ROOT),
      }),
    ],
  });
  const calculated: unknown = await eslint.calculateConfigForFile(path.join(ROOT, file));
  const rules = isRecord(calculated) ? calculated['rules'] : undefined;
  return isRecord(rules) ? rules : {};
}

const globMatches = (glob: string, file: string): boolean =>
  new RegExp(`^${glob.replace(/[.+?^${}()|[\]\\]/gu, '\\$&').replaceAll('*', '.*')}$`, 'u').test(
    file,
  );

function ruleNamesAt(blocks: readonly Linter.Config[], file: string): readonly string[] {
  return blocks
    .filter(
      (block) =>
        block.files === undefined ||
        block.files.some((pattern) => typeof pattern === 'string' && globMatches(pattern, file)),
    )
    .flatMap((block) => Object.keys(block.rules ?? {}));
}

describe('[changed-lint-baseline][DL-224] the generated set keeps the effective rules', () => {
  const samples = baseline();

  it('[CLB-0] [regression] the baseline holds the source and the test samples', () => {
    expect([...samples.keys()]).toEqual([
      'packages/core/src/index.ts',
      'packages/kernel/src/index.ts',
      'packages/cli/src/main.ts',
      'packages/lint/src/index.ts',
      'tools/scripts/changed-lint.ts',
      'tools/scripts/test/changed-lint.spec.ts',
      'packages/core/test/outcome.spec.ts',
    ]);
  });

  for (const [file, expected] of samples) {
    it(
      `[CLB-1] the rule count and digest for ${file} equal the baseline taken before the change`,
      async () => {
        const actual = fingerprint(await effectiveRules(file));
        expect({ file, ...actual }).toEqual({ file, ...expected });
      },
      CASE_TIMEOUT_MS,
    );
  }

  it('[CLB-2] [regression] a flipped level or option changes the digest and the order of the rules does not', () => {
    const base = fingerprint({ alpha: 2, beta: [1, { max: 8 }] });
    expect(fingerprint({ beta: ['warn', { max: 8 }], alpha: 'error' })).toEqual(base);
    expect(fingerprint({ alpha: 1, beta: [1, { max: 8 }] }).digest).not.toBe(base.digest);
    expect(fingerprint({ alpha: 2, beta: [1, { max: 9 }] }).digest).not.toBe(base.digest);
    expect(fingerprint({ alpha: 2, beta: [1, { max: 8 }], gamma: 0 })).toEqual(base);
    expect(base.count).toBe(2);
  });

  it('[CLB-3] a file that no block names gets only the entries without files', () => {
    const blocks = fullSet({
      ours: { rules: {} },
      local: { rules: {} },
      blocks: [
        { files: [...SCOPED_FILES], rules: { 'x/scoped': 'error' } },
        { rules: { 'x/everywhere': 'error' } },
      ],
    });
    expect(ruleNamesAt(blocks, ELSEWHERE_FILE)).toEqual(['x/everywhere']);
    expect(ruleNamesAt(blocks, SOURCE_FILE).toSorted()).toEqual(['x/everywhere', 'x/scoped']);
  });
});
