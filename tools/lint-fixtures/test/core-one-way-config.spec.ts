import { readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from '@rstest/core';
import { parseJson } from '@better-effect/tools-io/script-io';
import { runLintHost } from '@better-effect/tools-lint-rules/lint-host-run';

const repoRoot = path.resolve(import.meta.dirname, '../../..');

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
const SHORTHAND_FIXED = 'export const toRecord = (name: string): { name: string } => ({ name });\n';
const SHORTHAND_FIXTURE = 'tools/lint-fixtures/violations/object-shorthand.ts';
const CLEAN_FIXTURE = 'tools/lint-fixtures/clean/one-way-core.ts';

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

const loadEslintBlocks = async (): Promise<readonly Record<string, unknown>[]> => {
  const loaded: unknown = await import(pathToFileURL(path.join(repoRoot, 'eslint.config.ts')).href);
  return asList(isRecord(loaded) ? loaded['default'] : undefined).filter(isRecord);
};

const loadOxlintBlocks = async (): Promise<readonly Record<string, unknown>[]> => {
  const text = readFileSync(path.join(repoRoot, '.oxlintrc.json'), 'utf8');
  const parsed = await parseJson(text, 'oxlint config');
  const config = parsed.kind === 'ok' && isRecord(parsed.value) ? parsed.value : {};
  return [config, ...asList(config['overrides']).filter(isRecord)];
};

const dryRunOutput = async (file: string): Promise<{ status: number | null; output: unknown }> => {
  const result = runLintHost({
    bin: path.join(repoRoot, 'node_modules/.bin/eslint'),
    args: ['--fix-dry-run', '-f', 'json', file],
    cwd: repoRoot,
    label: `eslint --fix-dry-run ${file}`,
  });
  const parsed = await parseJson(result.stdout, 'eslint dry-run output');
  const entries = parsed.kind === 'ok' ? asList(parsed.value) : [];
  const first = entries[0];
  return { status: result.status, output: isRecord(first) ? first['output'] : undefined };
};

describe('core one-way rules in the root configs', () => {
  it('[CW-01] the root eslint config holds the eighteen core rules at error with no options', async () => {
    const blocks = await loadEslintBlocks();
    for (const rule of CORE_RULES) {
      const holders = blocks.filter((block) => rule in rulesOf(block));
      expect({ rule, holders: holders.length }).toStrictEqual({ rule, holders: 1 });
      expect({ rule, value: rulesOf(holders[0] ?? {})[rule] }).toStrictEqual({
        rule,
        value: 'error',
      });
    }
  });

  it('[CW-02] [regression] the oxlint config enables none of the eighteen core rules', async () => {
    const blocks = await loadOxlintBlocks();
    const everyRule = blocks.flatMap((block) => Object.keys(rulesOf(block)));
    expect(everyRule.length).toBeGreaterThan(0);
    const plain = everyRule.map((id) => id.replace(/^eslint\//, ''));
    expect(plain.filter((id) => CORE_RULES.includes(id))).toStrictEqual([]);
  });

  it('[CW-03] eslint --fix-dry-run rewrites a property written name: name to the shorthand', async () => {
    const run = await dryRunOutput(SHORTHAND_FIXTURE);
    expect(run.output).toBe(SHORTHAND_FIXED);
    expect(run.status).toBe(0);
  });

  it('[CW-04] [regression] eslint --fix-dry-run leaves the clean fixture unchanged', async () => {
    const run = await dryRunOutput(CLEAN_FIXTURE);
    expect(run.output).toBeUndefined();
    expect(run.status).toBe(0);
  });
});
