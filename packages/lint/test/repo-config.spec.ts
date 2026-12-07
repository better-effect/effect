import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { ESLint } from 'eslint';
import type { Linter } from 'eslint';
import { CATALOGUE } from '../src/catalogue.ts';
import { borrowed } from '../src/presets.ts';
import { renderOxlintrc } from '../src/repo/oxlint-config.ts';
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
const PLUGIN_PREFIX = '@better-effect';
const CODE: readonly string[] = ['packages/**/*.ts', 'tools/**/*.ts'];
const SRC: readonly string[] = ['packages/*/src/**/*.ts'];
const LIB: readonly string[] = ['packages/core/src/**/*.ts', 'packages/kernel/src/**/*.ts'];
const KERNEL: readonly string[] = ['packages/kernel/**'];
const TOOLS: readonly string[] = ['tools/**/*.ts'];
const TEST: readonly string[] = ['**/test/**', '**/*.spec.ts'];
const EXACT: readonly string[] = ['packages/core/test/unreachable.spec.ts'];
const OXLINTRC = '.oxlintrc.json';
const REGENERATE = 'pnpm --filter @better-effect/lint gen:repo-config';
const STATIC_OXLINT_KEYS: readonly string[] = [
  'plugins',
  'jsPlugins',
  'categories',
  'env',
  'ignorePatterns',
  'extends',
];
const CORE_FILE = 'packages/core/src/index.ts';
const SPEC_FILE = 'packages/core/test/unreachable.spec.ts';
const OTHER_SPEC_FILE = 'packages/core/test/named-error.spec.ts';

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
): RuleRow => ({
  id,
  host,
  internal,
});

const ruleNames = (blocks: readonly HostBlock[]): readonly string[] =>
  blocks.flatMap((block) => Object.keys(block.rules));

const entryOf = (blocks: readonly HostBlock[], name: string): unknown =>
  blocks.map((block) => block.rules[name]).findLast((entry) => entry !== undefined);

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

const eslintSeverityAt = async (
  blocks: readonly HostBlock[],
  file: string,
  name: string,
): Promise<unknown> => {
  const entry = await eslintEntryAt(blocks, file, name);
  const parts: readonly unknown[] = Array.isArray(entry) ? entry : [];
  return parts[0];
};

const firstDifference = (generated: string, checkedIn: string): string => {
  const left = generated.split('\n');
  const right = checkedIn.split('\n');
  const at = left.findIndex((line, index) => line !== right[index]);
  return at === -1 ? '' : `${OXLINTRC} line ${String(at + 1)}: ${REGENERATE}`;
};

const readRequires = (candidate: object): unknown => Reflect.get(candidate, 'requires');

const listOf = (value: unknown): readonly unknown[] => {
  if (!Array.isArray(value)) {
    return [];
  }
  const list: readonly unknown[] = value;
  return list;
};

const rootOptionsOf = (id: string): unknown => {
  const found = CATALOGUE.find((candidate) => candidate.id === id);
  const first = listOf(found === undefined ? undefined : Reflect.get(found, 'internal')).find(
    (entry) => isRecord(entry) && entry['gate'] === 'root',
  );
  return isRecord(first) ? first['options'] : undefined;
};

const recommendedOptionsOf = (id: string): unknown =>
  borrowed.recommended.find((candidate) => candidate.id === id)?.options;

describe('[repo-config][DL-219] the repository lint config is generated from the rows', () => {
  it('[RC-01] a row limited to ESLint appears in the ESLint blocks only', () => {
    const rows = [row('no-eval', [setting()], ['eslint'])];
    const seen = HOSTS.map((host) => ruleNames(buildHostBlocks(host, [], rows, 'root')));
    expect(seen).toEqual([['no-eval'], [], []]);
  });

  it('[RC-02] a setting limited to rslint is dropped for the other two hosts', () => {
    const rows = [row('no-eval', [setting({ hosts: ['rslint'] })])];
    const seen = HOSTS.map((host) => ruleNames(buildHostBlocks(host, [], rows, 'root')));
    expect(seen).toEqual([[], ['no-eval'], []]);
  });

  it('[RC-03] of two settings of one rule the later one decides for a file that matches both', async () => {
    const rows = [
      row('no-eval', [setting({ files: CODE }), setting({ level: 'off', files: EXACT })]),
    ];
    const blocks = buildHostBlocks('eslint', [], rows, 'root');
    expect(await eslintSeverityAt(blocks, CORE_FILE, 'no-eval')).toBe(2);
    expect(await eslintSeverityAt(blocks, SPEC_FILE, 'no-eval')).toBe(0);
  });

  it('[RC-04] one rule keeps different options for each host', () => {
    const rows = [
      row('complexity', [
        setting({ options: [10], hosts: ['eslint'] }),
        setting({ options: [{ max: 10 }], hosts: ['oxlint'] }),
      ]),
    ];
    const entries = HOSTS.map((host) =>
      entryOf(buildHostBlocks(host, [], rows, 'root'), 'complexity'),
    );
    expect(entries).toEqual([['error', 10], undefined, ['error', { max: 10 }]]);
  });

  it('[RC-05] oxlint spells a typescript-eslint rule with its own prefix and honours an explicit spelling', () => {
    const rows = [
      row('@typescript-eslint/no-explicit-any', [setting()]),
      {
        ...row('@typescript-eslint/no-implied-eval', [setting()]),
        ids: { oxlint: 'no-implied-eval' },
      },
    ];
    expect(ruleNames(buildHostBlocks('oxlint', [], rows, 'root')).toSorted()).toEqual([
      'no-implied-eval',
      'typescript/no-explicit-any',
    ]);
    expect(ruleNames(buildHostBlocks('eslint', [], rows, 'root')).toSorted()).toEqual([
      '@typescript-eslint/no-explicit-any',
      '@typescript-eslint/no-implied-eval',
    ]);
  });

  it('[RC-06] blocks follow the glob order and one files key makes one block', () => {
    const rows = [
      row('a', [setting({ files: TEST }), setting({ files: SRC })]),
      row('b', [setting({ files: EXACT }), setting({ files: TOOLS }), setting({ files: TEST })]),
      row('c', [setting({ files: KERNEL }), setting({ files: LIB }), setting({ files: CODE })]),
      row('d', [setting()]),
    ];
    const blocks = buildHostBlocks('eslint', [], rows, 'root');
    expect(blocks.map((block) => block.files)).toEqual([
      undefined,
      CODE,
      SRC,
      LIB,
      KERNEL,
      TOOLS,
      TEST,
      EXACT,
    ]);
    expect(blocks.find((block) => block.files === TEST)).toEqual({
      files: TEST,
      rules: { a: 'error', b: 'error' },
    });
  });

  it('[RC-07] a row with no internal settings appears in no host and no gate', () => {
    const rows = [row('no-eval', [])];
    for (const host of HOSTS) {
      for (const gate of GATES) {
        expect({ host, gate, names: ruleNames(buildHostBlocks(host, rows, rows, gate)) }).toEqual({
          host,
          gate,
          names: [],
        });
      }
    }
  });

  it('[RC-08] a setting of the changed gate never reaches the root blocks, and the reverse', () => {
    const rows = [
      row('no-eval', [setting({ gate: 'changed' })]),
      row('no-new-func', [setting({ gate: 'root' })]),
    ];
    for (const host of HOSTS) {
      expect(ruleNames(buildHostBlocks(host, [], rows, 'root'))).toEqual(['no-new-func']);
      expect(ruleNames(buildHostBlocks(host, [], rows, 'changed'))).toEqual(['no-eval']);
    }
  });

  it('[RC-09] the generated oxlint config is the checked-in .oxlintrc.json', () => {
    const generated = renderOxlintrc();
    const checkedIn = readFileSync(path.join(REPO_ROOT, OXLINTRC), 'utf8');
    expect(generated === checkedIn, firstDifference(generated, checkedIn)).toBe(true);
  });

  it('[RC-10] the generated oxlint config is valid JSON and keeps the static parts of the checked-in file', () => {
    const generated: unknown = JSON.parse(renderOxlintrc());
    const checkedIn: unknown = JSON.parse(readFileSync(path.join(REPO_ROOT, OXLINTRC), 'utf8'));
    expect(isRecord(generated) && isRecord(checkedIn)).toBe(true);
    if (isRecord(generated) && isRecord(checkedIn)) {
      for (const key of STATIC_OXLINT_KEYS) {
        expect({ key, value: generated[key] }).toEqual({ key, value: checkedIn[key] });
      }
    }
  });

  it('[RC-11] a row that names an unknown host fails with a message naming the row', () => {
    const rows = [row('bad-row', [setting()], ['webpack'])];
    expect(() => buildHostBlocks('eslint', [], rows, 'root')).toThrow(/bad-row/);
    const settingHost = [row('bad-setting', [setting({ hosts: ['webpack'] })])];
    expect(() => buildHostBlocks('eslint', [], settingHost, 'root')).toThrow(/bad-setting/);
  });

  it('[RC-12] an off setting with options fails with a message naming the row', () => {
    const rows = [row('contradiction', [setting({ level: 'off', options: [1] })])];
    expect(() => buildHostBlocks('eslint', [], rows, 'root')).toThrow(/contradiction/);
  });

  it('[RC-13] an empty row list gives blocks with no rules and does not fail', () => {
    for (const host of HOSTS) {
      for (const gate of GATES) {
        expect(ruleNames(buildHostBlocks(host, [], [], gate))).toEqual([]);
      }
    }
  });

  it('[RC-14] explicit-return-type is the only catalogue row that requires a compiler flag, and it is { flag: isolatedDeclarations, value: false }', () => {
    const required = CATALOGUE.filter((candidate) => readRequires(candidate) !== undefined);
    expect(required.map((candidate) => candidate.id)).toEqual(['explicit-return-type']);
    expect(readRequires(required[0] ?? {})).toEqual([
      { flag: 'isolatedDeclarations', value: false },
    ]);
  });

  it('[RC-15] our own rows are spelled with the plugin prefix in every host', () => {
    const rows = [row('no-floating-op', [setting()])];
    for (const host of HOSTS) {
      expect(ruleNames(buildHostBlocks(host, rows, [], 'root'))).toEqual([
        `${PLUGIN_PREFIX}/no-floating-op`,
      ]);
    }
  });

  it('[RC-16] a narrower off setting for one file removes the rule for that file only', async () => {
    const rows = [
      row('no-eval', [setting({ files: TEST }), setting({ level: 'off', files: EXACT })]),
    ];
    const blocks = buildHostBlocks('eslint', [], rows, 'root');
    expect(await eslintSeverityAt(blocks, OTHER_SPEC_FILE, 'no-eval')).toBe(2);
    expect(await eslintSeverityAt(blocks, SPEC_FILE, 'no-eval')).toBe(0);
    expect(await eslintEntryAt(blocks, CORE_FILE, 'no-eval')).toBeUndefined();
  });

  it('[RC-17] a row written for TEST then SRC still gives the SRC block first, as one written for SRC then TEST', () => {
    const testFirst = [row('a', [setting({ files: TEST }), setting({ files: SRC })])];
    const srcFirst = [row('a', [setting({ files: SRC }), setting({ files: TEST })])];
    for (const rows of [testFirst, srcFirst]) {
      const blocks = buildHostBlocks('eslint', [], rows, 'root');
      expect(blocks.map((block) => block.files)).toEqual([SRC, TEST]);
    }
  });

  it('[RC-18] the options of the root settings of no-empty and consistent-type-imports equal the ones of borrowed.recommended', () => {
    const noEmpty = rootOptionsOf('no-empty');
    expect(noEmpty).toEqual([{ allowEmptyCatch: false }]);
    expect(noEmpty).toEqual(recommendedOptionsOf('no-empty'));
    const typeImports = rootOptionsOf('consistent-type-imports');
    expect(typeImports).toEqual([{ prefer: 'type-imports', fixStyle: 'separate-type-imports' }]);
    expect(typeImports).toEqual(recommendedOptionsOf('@typescript-eslint/consistent-type-imports'));
  });

  it('[RC-19] invalid: a setting with an unknown gate fails with a message naming the row', () => {
    const unknownGate = Object.assign({}, setting(), { gate: 'sometimes' });
    const rows = [row('bad-gate', [unknownGate])];
    for (const host of HOSTS) {
      for (const gate of GATES) {
        expect(() => buildHostBlocks(host, [], rows, gate), `${host} ${gate}`).toThrow(/bad-gate/);
      }
    }
  });
});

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

  it('[RC-33] [regression] a setting with an unknown gate fails with a message naming the row', () => {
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
