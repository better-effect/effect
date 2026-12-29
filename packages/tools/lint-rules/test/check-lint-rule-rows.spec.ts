import { tmpdir } from 'node:os';
import path from 'node:path';
import { err as failed, ok } from '@better-effect/core';
import { afterEach, beforeEach, describe, expect, it, rs } from '@rstest/core';
import { eslintConfigs } from '../src/airlocks/lint-rule-rows-io.ts';
import { main } from '../src/check-lint-rule-rows.ts';
import type { ConfigSources } from '../src/check-lint-rule-rows.ts';
import { LintRuleRowsError } from '../src/lint-rule-rows-error.ts';
import {
  canonicalId,
  enabledFromEslint,
  enabledFromOxlint,
  formatMissing,
  missingRows,
} from '../src/lint-rule-rows.ts';
import type { LintTool } from '../src/lint-rule-rows.ts';

const FOLDER = tmpdir();
const ROWS_FILE = 'config/rows.ts';
const ARGS = ['--files', '*.ts', '--catalogue', 'c.ts', '--rows', ROWS_FILE, '--config', 'l.ts'];
const USAGE =
  'usage: check-lint-rule-rows.ts --files <pattern> ... --catalogue <file> --rows <file> --config <file>';

interface Run {
  readonly code: number;
  readonly out: string;
  readonly err: string;
}

interface OxlintRule {
  readonly scope: string;
  readonly value: string;
  readonly category: string;
  readonly type_aware: boolean;
}

const oxlintRule = (
  scope: string,
  value: string,
  category = 'correctness',
  typeAware = false,
): OxlintRule => ({ scope, value, category, type_aware: typeAware });

const printed = (fields: Readonly<Record<string, unknown>>): string =>
  JSON.stringify({ plugins: ['typescript'], categories: {}, rules: {}, ...fields });

const rulesList = (...rules: readonly OxlintRule[]): string => JSON.stringify(rules);

const unusedRslintNames: { readonly rslint: readonly string[] } = { rslint: [] };
const none = { ...unusedRslintNames, eslint: [], oxlint: [] };
const unusedRslintSource = { rslint: async () => Promise.resolve([{ rules: { 'no-eval': [2] } }]) };

const healthySources = (overrides: Partial<ConfigSources> = {}): ConfigSources => ({
  ...unusedRslintSource,
  eslint: async () => Promise.resolve(ok([{ rules: { 'no-eval': [2] } }])),
  oxlintConfig: async () =>
    Promise.resolve(
      ok(printed({ categories: { correctness: 'deny' }, rules: { 'no-eval': 'deny' } })),
    ),
  oxlintRules: async () => Promise.resolve(ok(rulesList(oxlintRule('eslint', 'no-debugger')))),
  rowIDs: async () => Promise.resolve(ok(['no-eval', 'no-debugger'])),
  ...overrides,
});

const exploded = () => failed(new LintRuleRowsError({ message: 'eslint: config exploded' }));

let out: string[] = [];
let err: string[] = [];

beforeEach(() => {
  out = [];
  err = [];
  rs.spyOn(console, 'log').mockImplementation((...parts: readonly unknown[]) => {
    out.push(parts.join(' '));
  });
  rs.spyOn(console, 'error').mockImplementation((...parts: readonly unknown[]) => {
    err.push(parts.join(' '));
  });
});

afterEach(() => {
  rs.restoreAllMocks();
});

const gate = async (
  args: readonly string[],
  sources: ConfigSources | undefined = healthySources(),
): Promise<Run> => {
  const code = await main([...ARGS, ...args], FOLDER, sources);
  return { code, out: out.join('\n'), err: err.join('\n') };
};

describe('[check-lint-rule-rows][DL-219] every enabled third-party rule has a catalogue row', () => {
  it('[LR-01] a rule that ESLint computes for a file and no row names is reported with its tool', () => {
    const enabled = enabledFromEslint([{ rules: { 'no-debugger': [2], 'no-eval': [1] } }]);
    expect(enabled).toEqual(['no-debugger', 'no-eval']);
    expect(missingRows({ ...none, eslint: enabled }, ['no-eval'])).toEqual([
      { rule: 'no-debugger', tools: ['eslint'] },
    ]);
  });

  it('[LR-02] off and 0 do not enable a rule, every other level and array form does', () => {
    const configs = [
      {
        rules: {
          'off-word': 'off',
          'off-zero': 0,
          'off-array': [0],
          'off-array-word': ['off', { x: 1 }],
          'on-warn': 'warn',
          'on-error': 'error',
          'on-one': 1,
          'on-two': 2,
          'on-array': [1],
          'on-array-options': ['error', { x: 1 }],
        },
      },
    ];
    expect(enabledFromEslint(configs)).toEqual([
      'on-array',
      'on-array-options',
      'on-error',
      'on-one',
      'on-two',
      'on-warn',
    ]);
  });

  it('[LR-02] a rule enabled for any file counts, even when another file switches it off', () => {
    const configs = [{ rules: { a: [2] } }, { rules: { a: [0], b: [2] } }, { plugins: {} }];
    expect(enabledFromEslint(configs)).toEqual(['a', 'b']);
  });

  it('[LR-03] an oxlint category enables its non-type-aware rules of the plugins that are on', () => {
    const enabled = enabledFromOxlint(
      printed({ categories: { correctness: 'deny' } }),
      rulesList(
        oxlintRule('typescript', 'no-this-alias'),
        oxlintRule('eslint', 'no-debugger'),
        oxlintRule('eslint', 'no-console', 'pedantic'),
      ),
    );
    expect(enabled).toEqual(['@typescript-eslint/no-this-alias', 'no-debugger']);
  });

  it('[LR-04] a type-aware rule, a plugin that is off and a category set to allow stay off', () => {
    const enabled = enabledFromOxlint(
      printed({ categories: { correctness: 'deny', suspicious: 'allow' } }),
      rulesList(
        oxlintRule('typescript', 'no-floating-promises', 'correctness', true),
        oxlintRule('unicorn', 'no-new-array'),
        oxlintRule('eslint', 'no-caller', 'suspicious'),
        oxlintRule('eslint', 'no-debugger'),
      ),
    );
    expect(enabled).toEqual(['no-debugger']);
  });

  it('[LR-05] an explicit oxlint off cancels the category, an explicit level adds a rule', () => {
    const enabled = enabledFromOxlint(
      printed({
        categories: { correctness: 'deny' },
        rules: { 'no-debugger': 'off', 'typescript/no-this-alias': 0, 'no-eval': 'deny' },
      }),
      rulesList(
        oxlintRule('eslint', 'no-debugger'),
        oxlintRule('typescript', 'no-this-alias'),
        oxlintRule('eslint', 'no-eval', 'restriction'),
      ),
    );
    expect(enabled).toEqual(['no-eval']);
  });

  it('[LR-06] typescript/x and @typescript-eslint/x are one rule, and core rules keep their name', () => {
    expect(canonicalId('typescript/no-explicit-any')).toBe('@typescript-eslint/no-explicit-any');
    expect(canonicalId('@typescript-eslint/no-explicit-any')).toBe(
      '@typescript-eslint/no-explicit-any',
    );
    expect(canonicalId('no-eval')).toBe('no-eval');
    expect(canonicalId('import/no-namespace')).toBe('import/no-namespace');
    expect(canonicalId('local/no-export-all')).toBe('local/no-export-all');
    const fromOxlint = enabledFromOxlint(
      printed({ rules: { 'typescript/no-explicit-any': 'deny' } }),
      rulesList(),
    );
    const fromEslint = enabledFromEslint([
      { rules: { '@typescript-eslint/no-explicit-any': [2] } },
    ]);
    expect(missingRows({ ...none, eslint: fromEslint, oxlint: fromOxlint }, [])).toEqual([
      { rule: '@typescript-eslint/no-explicit-any', tools: ['eslint', 'oxlint'] },
    ]);
  });

  it('[LR-08] @better-effect rules are skipped and local rules need a row', () => {
    const enabled = { ...none, oxlint: ['@better-effect/no-floating-op', 'local/no-export-all'] };
    expect(missingRows(enabled, [])).toEqual([{ rule: 'local/no-export-all', tools: ['oxlint'] }]);
    expect(missingRows(enabled, ['local/no-export-all'])).toEqual([]);
  });

  it('[LR-09] a row for a rule nobody enables is not an error', () => {
    expect(missingRows(none, ['no-eval', 'no-unused-row'])).toEqual([]);
    expect(missingRows({ ...none, eslint: ['no-eval'] }, ['no-eval', 'no-unused-row'])).toEqual([]);
  });

  it('[LR-10] the message names the rule, the tools and the file to edit', () => {
    expect(formatMissing({ rule: 'no-debugger', tools: ['eslint', 'oxlint'] }, ROWS_FILE)).toBe(
      `lint-rule-rows: no-debugger is enabled by eslint and oxlint and has no row; add a row to ${ROWS_FILE}`,
    );
    expect(formatMissing({ rule: 'no-eval', tools: ['eslint'] }, ROWS_FILE)).toBe(
      `lint-rule-rows: no-eval is enabled by eslint and has no row; add a row to ${ROWS_FILE}`,
    );
  });

  it('[LR-11] an upgrade that adds a correctness rule with no row fails the gate', async () => {
    const upgraded = healthySources({
      oxlintRules: async () =>
        Promise.resolve(
          ok(
            rulesList(
              oxlintRule('eslint', 'no-debugger'),
              oxlintRule('eslint', 'no-brand-new-check'),
            ),
          ),
        ),
    });
    const result = await gate([], upgraded);
    expect(result.code).toBe(1);
    expect(result.out).toBe('');
    expect(result.err).toBe(
      formatMissing({ rule: 'no-brand-new-check', tools: ['oxlint'] }, ROWS_FILE),
    );
  });

  it('[LR-12] a tool whose configuration cannot be read ends the gate with status 2 and its name', async () => {
    const broken: readonly [LintTool, Partial<ConfigSources>, string][] = [
      ['oxlint', { oxlintConfig: async () => Promise.resolve(ok('{not json')) }, 'oxlint'],
      ['eslint', { eslint: async () => Promise.resolve(exploded()) }, 'eslint'],
    ];
    for (const [tool, overrides, name] of broken) {
      const result = await gate([], healthySources(overrides));
      expect({ tool, code: result.code, out: result.out }).toEqual({ tool, code: 2, out: '' });
      expect(result.err).toContain(name);
    }
  });

  it('[LR-12] the reason of a failed tool is printed with its name', async () => {
    const result = await gate(
      [],
      healthySources({ eslint: async () => Promise.resolve(exploded()) }),
    );
    expect(result.err).toContain('lint-rule-rows: eslint:');
    expect(result.err).toContain('config exploded');
  });

  it('[ACL-59] an ESLint config that cannot be read gives a failure "eslint: <message>", never a throw', async () => {
    const result = await eslintConfigs(path.join(FOLDER, 'no-such-folder-for-eslint'), ['*.ts']);
    expect(result.kind).toBe('failure');
    expect(result.kind === 'failure' ? result.error.message : '').toMatch(/^eslint: .+/u);
  });

  it('[LR-13] a tool that reports no rules at all is an error, never success', async () => {
    const empty: readonly [LintTool, Partial<ConfigSources>][] = [
      ['eslint', { eslint: async () => Promise.resolve(ok([{ rules: {} }])) }],
      ['eslint', { eslint: async () => Promise.resolve(ok([])) }],
      [
        'oxlint',
        {
          oxlintConfig: async () => Promise.resolve(ok(printed({}))),
          oxlintRules: async () => Promise.resolve(ok('[]')),
        },
      ],
    ];
    for (const [tool, overrides] of empty) {
      const result = await gate([], healthySources(overrides));
      expect({ tool, code: result.code, out: result.out }).toEqual({ tool, code: 2, out: '' });
      expect(result.err).toContain(tool);
    }
  });

  it('[LR-30] the gate does not read the removed configuration', async () => {
    let reads = 0;
    const removedReader = {
      rslint: async () => {
        reads += 1;
        return Promise.resolve([{ rules: { 'no-eval': 'error' } }]);
      },
    };
    const sources = { ...healthySources(), ...removedReader };
    expect(await gate([], sources)).toMatchObject({ code: 0 });
    expect(reads).toBe(0);
  });

  it('[LR-40] a call that lacks one of the four options, or gives it an empty value, prints the usage and ends with 2', async () => {
    const options = ['--files', '--catalogue', '--rows', '--config'];
    const calls = options.flatMap((option) => {
      const at = ARGS.indexOf(option);
      return [ARGS.toSpliced(at, 2), ARGS.toSpliced(at + 1, 1, '')];
    });
    for (const call of calls) {
      expect(await main(call, FOLDER, healthySources()), call.join(' ')).toBe(2);
    }
    expect(out).toEqual([]);
    expect(err).toEqual(calls.map(() => USAGE));
  });

  it('[LR-41] a getter of the sources that throws rejects main and prints nothing', async () => {
    const boom = new Error('from the sources getter');
    const sources = Object.defineProperty(healthySources(), 'eslint', {
      get: () => {
        throw boom;
      },
    });
    await expect(main(ARGS, FOLDER, sources)).rejects.toBe(boom);
    expect(out).toEqual([]);
    expect(err).toEqual([]);
  });

  it('[LR-16] a call with an argument prints the usage and ends with status 2', async () => {
    expect(await gate(['--fix'])).toEqual({ code: 2, out: '', err: USAGE });
  });

  it('[LR-17] when every enabled rule has a row the gate prints the checked count and ends with 0', async () => {
    const result = await gate([]);
    expect(result).toEqual({
      code: 0,
      out: 'lint-rule-rows: rules checked: 2, every enabled rule has a catalogue row',
      err: '',
    });
  });
});
