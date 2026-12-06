import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from '@rstest/core';
import { parseJson } from '../../scripts/airlocks/script-io.ts';
import { runLintHost } from '../../scripts/lint-host-run.ts';

const repoRoot = path.resolve(import.meta.dirname, '../../..');
const fixturesRoot = path.join(repoRoot, 'tools/lint-fixtures');

const CORE_RULES: readonly string[] = [
  'object-shorthand',
  'prefer-template',
  'prefer-object-has-own',
  'logical-assignment-operators',
  'no-nested-ternary',
  'no-return-assign',
  'no-sequences',
  'no-multi-assign',
  'no-labels',
  'no-implicit-coercion',
  'yoda',
  'no-else-return',
  'no-lonely-if',
  'no-useless-return',
  'array-callback-return',
  'no-self-compare',
  'radix',
  'symbol-description',
];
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
const SCRATCH_FILE = 'sample.ts';
const SHORTHAND_FIXED = 'export const toRecord = (name: string): { name: string } => ({ name });\n';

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

const fixedCopy = (source: string): string => {
  const directory = mkdtempSync(path.join(tmpdir(), 'core-one-way-'));
  try {
    writeFileSync(path.join(directory, 'tsconfig.json'), SCRATCH_TSCONFIG);
    const file = path.join(directory, SCRATCH_FILE);
    writeFileSync(file, source);
    runLintHost({
      bin: path.join(repoRoot, 'node_modules/.bin/rslint'),
      args: ['--config', path.join(repoRoot, 'rslint.config.ts'), '--fix', file],
      cwd: repoRoot,
      label: 'rslint --fix core one-way rules',
    });
    return readFileSync(file, 'utf8');
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
};

describe('core one-way rules in the root configs', () => {
  it('[CW-01] the rslint config holds the eighteen core rules at error with no options', async () => {
    const blocks = await loadRslintBlocks();
    for (const rule of CORE_RULES) {
      const holders = blocks.filter((block) => rule in rulesOf(block));
      expect({ rule, holders: holders.length }).toEqual({ rule, holders: 1 });
      expect({ rule, value: rulesOf(holders[0] ?? {})[rule] }).toEqual({ rule, value: 'error' });
    }
  });

  it('[CW-02] [regression] the oxlint config enables none of the eighteen core rules', async () => {
    const blocks = await loadOxlintBlocks();
    const everyRule = blocks.flatMap((block) => Object.keys(rulesOf(block)));
    expect(everyRule.length).toBeGreaterThan(0);
    const plain = everyRule.map((id) => id.replace(/^eslint\//, ''));
    expect(plain.filter((id) => CORE_RULES.includes(id))).toEqual([]);
  });

  it('[CW-03] rslint --fix rewrites a property written name: name to the shorthand', () => {
    const fixed = fixedCopy(
      readFileSync(path.join(fixturesRoot, 'violations/object-shorthand.ts'), 'utf8'),
    );
    expect(fixed).toBe(SHORTHAND_FIXED);
  });

  it('[CW-04] [regression] rslint --fix leaves a property already in shorthand unchanged', () => {
    expect(fixedCopy(SHORTHAND_FIXED)).toBe(SHORTHAND_FIXED);
  });
});
