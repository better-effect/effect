import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { ESLint } from 'eslint';
import type { Linter } from 'eslint';
import { CATALOGUE } from '../src/catalogue.ts';
import { borrowed } from '../src/presets.ts';
import { scopeRef } from '../src/catalogue/scopes.ts';
import type { Scope } from '../src/catalogue/scopes.ts';
import { buildHostBlocks as buildScopedBlocks } from '../src/repo/rule-blocks.ts';
import type {
  HostBlock,
  InternalGate,
  InternalSetting,
  LintHost,
  RuleRow,
} from '../src/repo/rule-blocks.ts';
import { FIXTURE_SCOPES } from './support/fixture-scopes.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const HOSTS: readonly LintHost[] = ['eslint', 'oxlint'];
const GATES: readonly InternalGate[] = ['root', 'changed'];
const PLUGIN_PREFIX = '@better-effect';
const CODE: readonly string[] = ['packages/**/*.ts', 'tools/**/*.ts'];
const SRC: readonly string[] = ['packages/*/src/**/*.ts'];
const LIB: readonly string[] = ['packages/core/src/**/*.ts', 'packages/kernel/src/**/*.ts'];
const KERNEL: readonly string[] = ['packages/kernel/**'];
const TOOLS: readonly string[] = ['tools/**/*.ts'];
const TEST: readonly string[] = ['**/test/**', '**/*.spec.ts'];
const EXACT: readonly string[] = ['packages/core/test/unreachable.spec.ts'];
const IN = {
  code: ['code'],
  src: ['src'],
  lib: ['lib'],
  kernel: ['kernel'],
  tools: ['tools'],
  test: ['test'],
  exact: ['unreachable-spec'],
} as const satisfies Readonly<Record<string, Scope>>;
const CORE_FILE = 'packages/core/src/index.ts';
const SPEC_FILE = 'packages/core/test/unreachable.spec.ts';
const OTHER_SPEC_FILE = 'packages/core/test/named-error.spec.ts';

const buildHostBlocks = (
  host: LintHost,
  rows: readonly RuleRow[],
  borrowedRows: readonly RuleRow[],
  gate: InternalGate,
): readonly HostBlock[] => buildScopedBlocks(host, rows, borrowedRows, gate, FIXTURE_SCOPES);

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
    expect(seen).toStrictEqual([['no-eval'], []]);
  });

  it('[RC-02] [regression] a setting limited to eslint is dropped for oxlint', () => {
    const rows = [row('no-eval', [setting({ hosts: ['eslint'] })])];
    const seen = HOSTS.map((host) => ruleNames(buildHostBlocks(host, [], rows, 'root')));
    expect(seen).toStrictEqual([['no-eval'], []]);
  });

  it('[RC-03] of two settings of one rule the later one decides for a file that matches both', async () => {
    const rows = [
      row('no-eval', [setting({ files: IN.code }), setting({ level: 'off', files: IN.exact })]),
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
    expect(entries).toStrictEqual([
      ['error', 10],
      ['error', { max: 10 }],
    ]);
  });

  it('[RC-05] oxlint spells a typescript-eslint rule with its own prefix and honours an explicit spelling', () => {
    const rows = [
      row('@typescript-eslint/no-explicit-any', [setting()]),
      {
        ...row('@typescript-eslint/no-implied-eval', [setting()]),
        ids: { oxlint: 'no-implied-eval' },
      },
    ];
    expect(ruleNames(buildHostBlocks('oxlint', [], rows, 'root')).toSorted()).toStrictEqual([
      'no-implied-eval',
      'typescript/no-explicit-any',
    ]);
    expect(ruleNames(buildHostBlocks('eslint', [], rows, 'root')).toSorted()).toStrictEqual([
      '@typescript-eslint/no-explicit-any',
      '@typescript-eslint/no-implied-eval',
    ]);
  });

  it('[RC-06] blocks follow the glob order and one files key makes one block', () => {
    const rows = [
      row('a', [setting({ files: IN.test }), setting({ files: IN.src })]),
      row('b', [
        setting({ files: IN.exact }),
        setting({ files: IN.tools }),
        setting({ files: IN.test }),
      ]),
      row('c', [
        setting({ files: IN.kernel }),
        setting({ files: IN.lib }),
        setting({ files: IN.code }),
      ]),
      row('d', [setting()]),
    ];
    const blocks = buildHostBlocks('eslint', [], rows, 'root');
    expect(blocks.map((block) => block.files)).toStrictEqual([
      undefined,
      CODE,
      SRC,
      LIB,
      KERNEL,
      TOOLS,
      TEST,
      EXACT,
    ]);
    expect(
      blocks.find((block) => JSON.stringify(block.files) === JSON.stringify(TEST)),
    ).toStrictEqual({
      files: TEST,
      rules: { a: 'error', b: 'error' },
    });
  });

  it('[RC-07] a row with no internal settings appears in no host and no gate', () => {
    const rows = [row('no-eval', [])];
    for (const host of HOSTS) {
      for (const gate of GATES) {
        expect({
          host,
          gate,
          names: ruleNames(buildHostBlocks(host, rows, rows, gate)),
        }).toStrictEqual({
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
      expect(ruleNames(buildHostBlocks(host, [], rows, 'root'))).toStrictEqual(['no-new-func']);
      expect(ruleNames(buildHostBlocks(host, [], rows, 'changed'))).toStrictEqual(['no-eval']);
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
        expect(ruleNames(buildHostBlocks(host, [], [], gate))).toStrictEqual([]);
      }
    }
  });

  it('[RC-14] explicit-return-type is the only catalogue row that requires a compiler flag, and it is { flag: isolatedDeclarations, value: false }', () => {
    const required = CATALOGUE.filter((candidate) => readRequires(candidate) !== undefined);
    expect(required.map((candidate) => candidate.id)).toStrictEqual(['explicit-return-type']);
    expect(readRequires(required[0] ?? {})).toStrictEqual([
      { flag: 'isolatedDeclarations', value: false },
    ]);
  });

  it('[RC-15] our own rows are spelled with the plugin prefix in every host', () => {
    const rows = [row('no-floating-op', [setting()])];
    for (const host of HOSTS) {
      expect(ruleNames(buildHostBlocks(host, rows, [], 'root'))).toStrictEqual([
        `${PLUGIN_PREFIX}/no-floating-op`,
      ]);
    }
  });

  it('[RC-16] a narrower off setting for one file removes the rule for that file only', async () => {
    const rows = [
      row('no-eval', [setting({ files: IN.test }), setting({ level: 'off', files: IN.exact })]),
    ];
    const blocks = buildHostBlocks('eslint', [], rows, 'root');
    expect(await eslintSeverityAt(blocks, OTHER_SPEC_FILE, 'no-eval')).toBe(2);
    expect(await eslintSeverityAt(blocks, SPEC_FILE, 'no-eval')).toBe(0);
    expect(await eslintEntryAt(blocks, CORE_FILE, 'no-eval')).toBeUndefined();
  });

  it('[RC-17] a row written for TEST then SRC still gives the SRC block first, as one written for SRC then TEST', () => {
    const testFirst = [row('a', [setting({ files: IN.test }), setting({ files: IN.src })])];
    const srcFirst = [row('a', [setting({ files: IN.src }), setting({ files: IN.test })])];
    for (const rows of [testFirst, srcFirst]) {
      const blocks = buildHostBlocks('eslint', [], rows, 'root');
      expect(blocks.map((block) => block.files)).toStrictEqual([SRC, TEST]);
    }
  });

  it('[RC-18] the options of the root settings of no-empty and consistent-type-imports equal the ones of borrowed.recommended', () => {
    const noEmpty = rootOptionsOf('no-empty');
    expect(noEmpty).toStrictEqual([{ allowEmptyCatch: false }]);
    expect(noEmpty).toStrictEqual(recommendedOptionsOf('no-empty'));
    const typeImports = rootOptionsOf('consistent-type-imports');
    expect(typeImports).toStrictEqual([
      { prefer: 'type-imports', fixStyle: 'separate-type-imports' },
    ]);
    expect(typeImports).toStrictEqual(
      recommendedOptionsOf('@typescript-eslint/consistent-type-imports'),
    );
  });

  it('[RC-20] a row names its files by scope and the scope map of the repository gives the globs', () => {
    const rows = [row('no-eval', [setting({ files: ['src', 'tool-package-src'] })])];
    const [block] = buildHostBlocks('eslint', [], rows, 'root');
    expect(block?.files).toStrictEqual([
      ...FIXTURE_SCOPES.src,
      ...FIXTURE_SCOPES['tool-package-src'],
    ]);
    const other = { ...FIXTURE_SCOPES, src: ['lib/**/*.ts'] };
    const [moved] = buildScopedBlocks('eslint', [], rows, 'root', other);
    expect(moved?.files).toStrictEqual(['lib/**/*.ts', ...FIXTURE_SCOPES['tool-package-src']]);
  });

  it('[RC-21] a scope reference in the options becomes the list of the scope map, and other options stay', () => {
    const options = [{ allowDirs: scopeRef('kernel-folder'), anywhere: true }];
    const rows = [row('airlock-at-edges', [setting({ options })])];
    const other = { ...FIXTURE_SCOPES, 'kernel-folder': ['lib/kernel'] };
    const [block] = buildScopedBlocks('eslint', rows, [], 'root', other);
    expect(block?.rules[`${PLUGIN_PREFIX}/airlock-at-edges`]).toStrictEqual([
      'error',
      { allowDirs: ['lib/kernel'], anywhere: true },
    ]);
  });

  it('[RC-22] invalid: a setting that names a path or an unknown scope fails with a message naming the row and the name', () => {
    const unknown = Object.assign({}, setting(), { files: ['packages/*/src/**/*.ts'] });
    const rows = [row('bad-scope', [unknown])];
    expect(() => buildHostBlocks('eslint', [], rows, 'root')).toThrow(
      /bad-scope.*unknown scope "packages\/\*\/src/u,
    );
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
