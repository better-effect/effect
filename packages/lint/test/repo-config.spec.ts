import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { ESLint } from 'eslint';
import type { Linter } from 'eslint';
import { buildHostBlocks } from '../src/repo/rule-blocks.ts';
import type {
  HostBlock,
  HostGate,
  InternalSetting,
  LintHost,
  RuleRow,
} from '../src/repo/rule-blocks.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const HOSTS: readonly LintHost[] = ['eslint', 'rslint', 'oxlint'];
const GATES: readonly HostGate[] = ['root', 'changed'];
const CODE: readonly string[] = ['packages/**/*.ts', 'tools/**/*.ts'];
const EXACT: readonly string[] = ['packages/core/test/unreachable.spec.ts'];
const CORE_FILE = 'packages/core/src/index.ts';
const SPEC_FILE = 'packages/core/test/unreachable.spec.ts';

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const setting = (fields: Partial<InternalSetting> = {}): InternalSetting => ({
  gate: 'root',
  level: 'error',
  ...fields,
});

const row = (
  id: string,
  internal: readonly InternalSetting[],
  host: readonly string[] = HOSTS,
): RuleRow => ({ id, host, internal });

const ruleNames = (blocks: readonly HostBlock[]): readonly string[] =>
  blocks.flatMap((block) => Object.keys(block.rules));

const toLinterRules = (block: HostBlock): Linter.RulesRecord =>
  Object.fromEntries(
    Object.entries(block.rules).map(([name, entry]): [string, Linter.RuleEntry] => [
      name,
      typeof entry === 'string' ? entry : [entry[0], ...entry.slice(1)],
    ]),
  );

const eslintEntryAt = async (
  blocks: readonly HostBlock[],
  file: string,
  name: string,
): Promise<unknown> => {
  const eslint = new ESLint({
    cwd: REPO_ROOT,
    overrideConfigFile: true,
    overrideConfig: blocks.map((block): Linter.Config => ({
      files: block.files === undefined ? ['**/*.ts'] : [...block.files],
      rules: toLinterRules(block),
    })),
  });
  const calculated: unknown = await eslint.calculateConfigForFile(path.join(REPO_ROOT, file));
  const rules = isRecord(calculated) ? calculated['rules'] : undefined;
  return isRecord(rules) ? rules[name] : undefined;
};

describe('[repo-config][DL-224] the both gate serves the root configs and changed-lint', () => {
  it('[RC-30] a both setting reaches the root blocks and the changed blocks', () => {
    const rows = [row('no-eval', [setting({ gate: 'both', options: [{ strict: true }] })])];
    for (const host of HOSTS) {
      for (const gate of GATES) {
        expect({ host, gate, names: ruleNames(buildHostBlocks(host, [], rows, gate)) }).toEqual({
          host,
          gate,
          names: ['no-eval'],
        });
      }
    }
  });

  it('[RC-31] a both off written after a changed error wins in the changed blocks', async () => {
    const rows = [
      row('no-eval', [
        setting({ gate: 'changed', files: CODE }),
        setting({ gate: 'both', level: 'off', files: EXACT }),
      ]),
    ];
    const blocks = buildHostBlocks('eslint', [], rows, 'changed');
    expect(await eslintEntryAt(blocks, CORE_FILE, 'no-eval')).toEqual([2]);
    expect(await eslintEntryAt(blocks, SPEC_FILE, 'no-eval')).toEqual([0]);
  });

  it('[RC-32] a changed setting after a both setting wins in the changed blocks only', async () => {
    const rows = [
      row('no-eval', [
        setting({ gate: 'both', files: CODE }),
        setting({ gate: 'changed', level: 'off', files: EXACT }),
      ]),
    ];
    const changed = buildHostBlocks('eslint', [], rows, 'changed');
    const root = buildHostBlocks('eslint', [], rows, 'root');
    expect(await eslintEntryAt(changed, SPEC_FILE, 'no-eval')).toEqual([0]);
    expect(await eslintEntryAt(root, SPEC_FILE, 'no-eval')).toEqual([2]);
  });

  it('[RC-33] a setting with an unknown gate fails with a message naming the row', () => {
    const odd: RuleRow = row('odd-gate-row', [
      // @ts-expect-error the gate is none of the three gates on purpose
      setting({ gate: 'sometimes' }),
    ]);
    for (const gate of GATES) {
      expect(() => buildHostBlocks('eslint', [], [odd], gate)).toThrow(/odd-gate-row/);
    }
  });

  it('[RC-34] a both setting limited to rslint is dropped for ESLint', () => {
    const rows = [row('no-eval', [setting({ gate: 'both', hosts: ['rslint'] })])];
    for (const gate of GATES) {
      expect(ruleNames(buildHostBlocks('eslint', [], rows, gate))).toEqual([]);
      expect(ruleNames(buildHostBlocks('rslint', [], rows, gate))).toEqual(['no-eval']);
    }
  });
});
