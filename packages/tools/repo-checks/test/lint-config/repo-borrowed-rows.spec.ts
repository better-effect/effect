import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import type { InternalSetting, RuleRow } from '@better-effect/lint/internal';
import { borrowed } from '../../../../lint/src/presets/borrowed.ts';
import { expandOptions, expandScope } from '../../../../lint/src/repo/scopes.ts';
import { PRESET_ROWS } from '../../../../../tools/config/lint/borrowed-presets.ts';
import { SCOPE_NAMES } from '../../../../../tools/config/lint/scope-names.ts';
import { publicExportsOf } from '../../../../../tools/scripts/changed-lint-public.ts';
import { effectiveRules } from '../../../../lint/test/support/effective-rules.ts';
import { REPO_ROWS, REPO_SCOPES, repoGateBlocks as gateBlocks } from './repo-scopes.ts';

const ROOT = path.resolve(import.meta.dirname, '../../../../..');
const UNREACHABLE_SPEC_FILE = 'packages/core/test/unreachable.spec.ts';
const SIBLING_SPEC_FILE = 'packages/core/test/index.spec.ts';
const NO_RESTRICTED_SYNTAX = 'no-restricted-syntax';
const REQUIRE_AWAIT = '@typescript-eslint/require-await';
const NAMING_RULE = '@typescript-eslint/naming-convention';
const STRICT_BOOLEAN = '@typescript-eslint/strict-boolean-expressions';
const DOT_NOTATION = '@typescript-eslint/dot-notation';
const MODULE_STATE = 'local/no-module-state';
const LITERAL_EXPECT = 'local/no-literal-expect';
const LOOP_ONLY = 'local/no-loop-only-expect';
const FILE_WIDE = 'local/no-file-wide-disable';
const EXACT_MESSAGE = 'local/exact-message-assertion';
const CONSTANT_COPY = 'local/no-constant-copy';
const CONSTANT_RESTATEMENT = 'local/no-constant-restatement';
const ABUSIVE = 'unicorn/no-abusive-eslint-disable';
const NEW_ERROR = 'unicorn/throw-new-error';
const SRC: readonly string[] = ['packages/*/src/**/*.ts'];
const TOOL_PACKAGE_SRC: readonly string[] = [
  'packages/tools/*/src/**/*.ts',
  'ze-factory/*/*/src/**/*.ts',
];
const STRICT_BOOLEAN_ROOT_FILES: readonly string[] = [
  'packages/**/*.ts',
  'ze-factory/**/*.ts',
  'tools/config/**/*.ts',
  'tools/scripts/**/*.ts',
  'tools/lint-local/**/*.ts',
  'tools/lint-fixtures/test/**/*.ts',
  'tools/lint-fixtures/clean/**/*.ts',
  'tools/lint-fixtures/violations/**/*.ts',
  'tools/rstest.config.ts',
];
const TOOLS: readonly string[] = ['tools/**/*.ts'];
const REFLECT_FILES: readonly string[] = [...TOOL_PACKAGE_SRC, 'tools/scripts/**/*.ts'];
const NO_REFLECT_GET = 'local/no-reflect-get';
const PASS_THROUGH = 'local/no-pass-through-module';
const ZE_FACTORY_FILES = 'ze-factory/**/*.ts';
const STRICT_BOOLEAN_OPTIONS = {
  allowString: false,
  allowNumber: false,
  allowNullableObject: true,
  allowNullableBoolean: true,
  allowNullableString: false,
  allowNullableNumber: false,
  allowNullableEnum: false,
  allowAny: false,
};
const TEMPLATE_RULE = '@typescript-eslint/restrict-template-expressions';
const TEMPLATE_OPTIONS = {
  allowAny: false,
  allowBoolean: false,
  allowNever: false,
  allowNullish: false,
  allowNumber: true,
  allowRegExp: false,
};
const EVERY_TS: readonly string[] = ['**/*.ts'];
const SPEC_FILES: readonly string[] = ['packages/*/test/**', 'tools/**/test/**', '**/*.spec.ts'];
const OUTCOME_LOSS_RULES: readonly string[] = [
  'no-unsafe-finally',
  'no-promise-executor-return',
  'preserve-caught-error',
];
const NINE_BORROWED: readonly (readonly [string, readonly unknown[]])[] = [
  ['no-empty', [{ allowEmptyCatch: false }]],
  ['consistent-type-imports', [{ prefer: 'type-imports', fixStyle: 'separate-type-imports' }]],
  ['no-eval', []],
  ['no-new-func', []],
  ['no-unsafe-finally', []],
  ['no-async-promise-executor', []],
  ['no-namespace', []],
  ['no-misused-promises', []],
  ['no-floating-promises', [{ ignoreVoid: false, ignoreIIFE: false }]],
];
const MEMO_SPEC_FILE = 'packages/cache/test/memo.spec.ts';
const MEMO_SOURCE_FILE = 'packages/cache/src/memo.ts';
const NO_OFF_RULES: readonly string[] = [
  'forward-signal',
  'name-your-ops',
  'no-effect-data-shape',
  'no-floating-op',
  'no-ignored-outcome',
  'no-instanceof-failure',
  'no-name-class-mismatch',
  'no-nonexhaustive-switch',
  'no-orphan-promise',
  'no-promise-all-in-op',
  'no-shared-op-state',
  'no-underscore-tag',
];
const ONE_WAY_TYPE_RULES: readonly (readonly [string, readonly unknown[]])[] = [
  ['@typescript-eslint/array-type', [{ default: 'array' }]],
  ['@typescript-eslint/consistent-type-definitions', ['interface']],
  ['@typescript-eslint/consistent-indexed-object-style', ['record']],
  ['@typescript-eslint/no-inferrable-types', [{ ignoreParameters: true }]],
  ['@typescript-eslint/explicit-member-accessibility', [{ accessibility: 'no-public' }]],
  ['@typescript-eslint/class-literal-property-style', ['fields']],
];
interface ResolvedSetting extends Omit<InternalSetting, 'files'> {
  readonly files?: readonly string[];
}

interface ResolvedRow extends Omit<RuleRow, 'internal'> {
  readonly internal: readonly ResolvedSetting[];
}

const ROWS: readonly RuleRow[] = REPO_ROWS;

function resolved({ files, options, ...rest }: InternalSetting): ResolvedSetting {
  return {
    ...rest,
    ...(options === undefined
      ? {}
      : { options: options.map((option) => expandOptions(option, REPO_SCOPES)) }),
    ...(files === undefined ? {} : { files: [...expandScope(files, REPO_SCOPES)] }),
  };
}

const rowOf = (id: string): ResolvedRow | undefined => {
  const row = ROWS.find((candidate) => candidate.id === id);
  return row === undefined ? undefined : { ...row, internal: row.internal.map(resolved) };
};

describe('[repo-borrowed-rows][DL-224] the rows hold what changed-lint listed by hand', () => {
  it('[BR-0] every row names its files by scope, and the repository lint config gives the globs', () => {
    const named = ROWS.flatMap((row) => row.internal.flatMap((setting) => setting.files ?? []));
    expect(named.length).toBeGreaterThan(0);
    expect(named.filter((name) => !SCOPE_NAMES.some((known) => known === name))).toStrictEqual([]);
    expect(named.filter((name) => name.includes('/'))).toStrictEqual([]);
    for (const name of SCOPE_NAMES) expect(REPO_SCOPES[name], name).toBeDefined();
  });

  it('[BR-1] local/no-module-state is an eslint-only row that is on for the sources at both gates', () => {
    const found = rowOf(MODULE_STATE);
    expect(found?.host).toStrictEqual(['eslint']);
    expect(found?.internal).toStrictEqual([
      {
        gate: 'root',
        level: 'error',
        files: [...SRC, ...TOOL_PACKAGE_SRC],
        options: [{ publicExports: publicExportsOf(ROOT) }],
      },
      { gate: 'changed', level: 'error', files: [...SRC, ...TOOL_PACKAGE_SRC] },
    ]);
  });

  it('[BR-4600-1] local/no-reflect-get is an oxlint-only row with a root warning and a changed error for the tool sources and scripts', () => {
    const found = rowOf(NO_REFLECT_GET);
    expect(found?.host).toStrictEqual(['oxlint']);
    expect(found?.internal).toMatchObject([
      { gate: 'root', level: 'warn', files: REFLECT_FILES },
      { gate: 'changed', level: 'error', files: REFLECT_FILES },
    ]);
    expect(found?.internal).toHaveLength(2);
  });

  it('[BR-4601-1] local/no-pass-through-module is an oxlint-only row that warns for the repository and fails a touched file', () => {
    const found = rowOf(PASS_THROUGH);
    const files = [...SRC, ...REFLECT_FILES];
    expect(found?.host).toStrictEqual(['oxlint']);
    expect(found?.internal).toMatchObject([
      { gate: 'root', level: 'warn', files },
      { gate: 'changed', level: 'error', files },
    ]);
    expect(found?.internal).toHaveLength(2);
  });

  it('[BR-2678-1] local/no-guard-copy is an oxlint-only row that is an error on sources, tool scripts and test files', () => {
    const found = rowOf('local/no-guard-copy');
    const sources = [...SRC, ...TOOL_PACKAGE_SRC];
    const scripts = ['tools/scripts/**/*.ts'];
    const tests = ['**/test/**', '**/*.spec.ts'];
    expect(found?.host).toStrictEqual(['oxlint']);
    expect(found?.internal).toMatchObject([
      { gate: 'root', level: 'error', files: sources },
      { gate: 'root', level: 'error', files: scripts },
      { gate: 'root', level: 'error', files: tests },
      { gate: 'changed', level: 'error', files: [...sources, ...scripts, ...tests] },
    ]);
    expect(found?.internal).toHaveLength(4);
  });

  it('[BR-4605-1] local/no-raw-git-env is an oxlint-only row for the spec files: a root warning with its reason and a changed error', () => {
    const found = rowOf('local/no-raw-git-env');
    expect(found?.host).toStrictEqual(['oxlint']);
    expect(found?.internal).toStrictEqual([
      {
        gate: 'root',
        level: 'warn',
        files: [...SPEC_FILES],
        reason: 'warn for the repository; enforced on touched files',
      },
      { gate: 'changed', level: 'error', files: [...SPEC_FILES] },
    ]);
  });

  it('[BR-2] strict-boolean-expressions is a root error with the gate options', () => {
    const found = rowOf(STRICT_BOOLEAN);
    expect(found?.host).toStrictEqual(['eslint']);
    const settings = found?.internal ?? [];
    expect(settings).toStrictEqual([
      {
        gate: 'root',
        level: 'error',
        files: STRICT_BOOLEAN_ROOT_FILES,
        options: [STRICT_BOOLEAN_OPTIONS],
      },
    ]);
    expect(settings.some(({ gate, level }) => gate === 'changed' && level === 'error')).toBe(false);
    expect(
      settings.some(
        ({ level, files }) => level === 'off' && files?.includes('tools/scripts/test/**') === true,
      ),
    ).toBe(false);
  });

  it('[BR-3] local/no-export-all is not a row, and the oxlint root config enables the catalogue rule', () => {
    expect(rowOf('local/no-export-all')).toBeUndefined();
    const oxlint = gateBlocks('oxlint', 'root', []).flatMap((block) => Object.entries(block.rules));
    expect(oxlint.find(([name]) => name === '@better-effect/no-wildcard-module-syntax')?.[1]).toBe(
      'error',
    );
  });

  it('[BR-4] each of the nine borrowed rules has a changed setting at error with its options', () => {
    const found = NINE_BORROWED.map(([id]) => [
      id,
      (rowOf(id)?.internal ?? [])
        .filter((setting) => setting.gate === 'changed')
        .map((setting) => [setting.level, setting.options ?? []]),
    ]);
    expect(found).toStrictEqual(NINE_BORROWED.map(([id, options]) => [id, [['error', options]]]));
  });

  it('[BR-5b] the rows that had a test-file off have no off setting', () => {
    for (const id of NO_OFF_RULES) {
      const offs = (rowOf(id)?.internal ?? []).filter((setting) => setting.level === 'off');
      expect(offs, id).toStrictEqual([]);
    }
  });

  it('[BR-21] [regression] local/no-file-wide-disable is an oxlint-only row with one root setting for the sources and tools and no changed setting', () => {
    const found = rowOf(FILE_WIDE);
    expect(found?.host).toStrictEqual(['oxlint']);
    expect(found?.internal).toMatchObject([
      { gate: 'root', level: 'error', files: [...SRC, ...TOOLS, ZE_FACTORY_FILES] },
    ]);
    expect(found?.internal).toHaveLength(1);
  });

  it('[BR-10] local/exact-message-assertion is an oxlint-only row with one changed setting for the spec files and no root setting', () => {
    const found = rowOf(EXACT_MESSAGE);
    expect(found?.host).toStrictEqual(['oxlint']);
    expect(found?.internal).toMatchObject([
      { gate: 'changed', level: 'error', files: [...SPEC_FILES] },
    ]);
    expect(found?.internal).toHaveLength(1);
    const oxlintRoot = gateBlocks('oxlint', 'root', []).flatMap((block) =>
      Object.keys(block.rules),
    );
    expect(oxlintRoot).not.toContain(EXACT_MESSAGE);
  });

  it('[BR-24] local/no-literal-expect is an oxlint-only error at both gates for the spec files', () => {
    const found = rowOf(LITERAL_EXPECT);
    expect(found?.host).toStrictEqual(['oxlint']);
    expect(found?.internal).toMatchObject([
      { gate: 'root', level: 'error', files: [...SPEC_FILES] },
      { gate: 'changed', level: 'error', files: [...SPEC_FILES] },
    ]);
    expect(found?.internal).toHaveLength(2);
  });

  it('[BR-23] jest/valid-title refuses a case title with no space after its id in every spec file', () => {
    expect(rowOf('jest/valid-title')?.internal).toStrictEqual([
      {
        gate: 'root',
        level: 'error',
        files: [...SPEC_FILES],
        options: [
          {
            ignoreTypeOfDescribeName: true,
            ignoreTypeOfTestName: true,
            mustNotMatch: {
              it: [
                String.raw`^\[[^\]]+\][^ \[]`,
                "Put one space between the id and the text of the title. Fix: it('[CS-01] reads the file', …).",
              ],
            },
          },
        ],
      },
    ]);
  });

  it('[BR-4608-1] local/no-constant-restatement is an oxlint-only row for the spec files: a root warning with the public exports and a changed error with no option', () => {
    const publicExports = publicExportsOf(ROOT);
    expect(publicExports['packages/core/src/resource.ts']).toStrictEqual([
      'DEFAULT_RELEASE_DEADLINE_MS',
      'resource',
    ]);
    const found = rowOf(CONSTANT_RESTATEMENT);
    expect(found?.host).toStrictEqual(['oxlint']);
    expect(found?.internal).toStrictEqual([
      { gate: 'root', level: 'warn', files: [...SPEC_FILES], options: [{ publicExports }] },
      { gate: 'changed', level: 'error', files: [...SPEC_FILES] },
    ]);
  });

  it('[BR-22] [regression] unicorn/no-abusive-eslint-disable is an oxlint-only row at error for every ts file', () => {
    const found = rowOf(ABUSIVE);
    expect(found?.host).toStrictEqual(['oxlint']);
    expect(found?.internal).toMatchObject([{ gate: 'root', level: 'error', files: EVERY_TS }]);
    expect(found?.internal).toHaveLength(1);
  });

  it('[BR-4598-1] local/no-constant-copy is an oxlint-only row that warns at the root and is an error on touched sources', () => {
    const found = rowOf(CONSTANT_COPY);
    const files = [...SRC, ...TOOL_PACKAGE_SRC];
    expect(found?.host).toStrictEqual(['oxlint']);
    expect(found?.internal).toMatchObject([
      { gate: 'root', level: 'warn', files },
      { gate: 'changed', level: 'error', files },
    ]);
    expect(found?.internal).toHaveLength(2);
  });

  it('[BR-4599-1] local/no-shared-copy is an oxlint-only row that warns at the root and is an error on touched sources, scripts and specs', () => {
    const found = rowOf('local/no-shared-copy');
    const files = [...SRC, ...TOOL_PACKAGE_SRC, 'tools/scripts/**/*.ts', ...SPEC_FILES];
    expect(found?.host).toStrictEqual(['oxlint']);
    expect(found?.internal).toMatchObject([
      {
        gate: 'root',
        level: 'warn',
        reason: 'warn for the repository; enforced on touched files',
        files,
      },
      { gate: 'changed', level: 'error', files },
    ]);
    expect(found?.internal).toHaveLength(2);
  });

  it('[BR-3836-1] unicorn/throw-new-error is an eslint-only row at error for every ts file, with no file left out', () => {
    const found = rowOf(NEW_ERROR);
    expect(found?.host).toStrictEqual(['eslint']);
    expect(found?.internal).toStrictEqual([{ gate: 'root', level: 'error', files: EVERY_TS }]);
  });

  it('[BR-6] method-signature-style requires properties across TypeScript files', () => {
    expect(rowOf('@typescript-eslint/method-signature-style')?.internal).toStrictEqual([
      { gate: 'root', level: 'error', files: EVERY_TS, options: ['property'] },
    ]);
  });

  it('[PF-4] promise-function-async applies to all TypeScript files in ESLint only', () => {
    const row = rowOf('@typescript-eslint/promise-function-async');
    expect(row?.host).toStrictEqual(['eslint']);
    expect(row?.internal).toStrictEqual([{ gate: 'root', level: 'error', files: EVERY_TS }]);
  });

  it('[BR-4606-2] [regression] prefer-for-of has no file exceptions', () => {
    expect(rowOf('@typescript-eslint/prefer-for-of')?.internal).toStrictEqual([
      { gate: 'root', level: 'error', files: EVERY_TS },
    ]);
  });

  it('[BR-4606-1] [regression] local/no-loop-only-expect is an eslint-only row that warns at the root and is an error on touched files, both for the spec files', () => {
    const found = rowOf(LOOP_ONLY);
    expect(found?.host).toStrictEqual(['eslint']);
    expect(found?.internal).toStrictEqual([
      {
        gate: 'root',
        level: 'warn',
        files: [...SPEC_FILES],
        reason: 'warn for the repository; enforced on touched files',
      },
      { gate: 'changed', level: 'error', files: [...SPEC_FILES] },
    ]);
  });

  it('[BR-1792-1] the three outcome-loss rules are ESLint rows with a root and a changed setting at error and no off', () => {
    for (const id of OUTCOME_LOSS_RULES) {
      const found = rowOf(id);
      expect(found?.host, id).toStrictEqual(['eslint']);
      expect(found?.internal, id).toMatchObject([
        { gate: 'root', level: 'error', files: EVERY_TS },
        { gate: 'changed', level: 'error' },
      ]);
    }
  });

  it('[BR-16] max-lines-per-function is an ESLint row with a root warning and a changed error at 600 for every ts file', () => {
    const found = rowOf('max-lines-per-function');
    const options = [{ max: 600, skipBlankLines: true, skipComments: true }];
    expect(found?.host).toStrictEqual(['eslint']);
    expect(found?.internal).toMatchObject([
      { gate: 'root', level: 'warn', files: EVERY_TS, options },
      { gate: 'changed', level: 'error', files: EVERY_TS, options },
    ]);
    expect(found?.internal).toHaveLength(2);
  });

  it('[BR-7] [regression] dot-notation is an eslint row with a root error and a changed error', () => {
    const found = rowOf(DOT_NOTATION);
    expect(found?.host).toStrictEqual(['eslint']);
    expect(found?.internal).toMatchObject([
      { gate: 'root', level: 'error' },
      { gate: 'changed', level: 'error' },
    ]);
    expect(found?.internal).toHaveLength(2);
  });

  it('[BR-8] each of the six one-way type rules is an eslint-only row with one root setting', () => {
    for (const [id, options] of ONE_WAY_TYPE_RULES) {
      const found = rowOf(id);
      expect(found?.host, id).toStrictEqual(['eslint']);
      expect(found?.internal, id).toMatchObject([{ gate: 'root', level: 'error', options }]);
      expect(found?.internal, id).toHaveLength(1);
    }
  });

  it('[BR-9] the generated eslint root blocks turn the six rules on and no oxlint block names them', () => {
    const eslint = gateBlocks('eslint', 'root', []).flatMap((block) => Object.entries(block.rules));
    const oxlint = new Set(
      gateBlocks('oxlint', 'root', []).flatMap((block) => Object.keys(block.rules)),
    );
    for (const [id, options] of ONE_WAY_TYPE_RULES) {
      expect(eslint.find(([name]) => name === id)?.[1], id).toStrictEqual(['error', ...options]);
      expect(oxlint.has(id), id).toBe(false);
      expect(oxlint.has(id.replace('@typescript-eslint/', 'typescript/')), id).toBe(false);
    }
  });

  it('[BR-4588-1] restrict-template-expressions is an eslint-only preset row with one root setting that accepts a number', () => {
    const found = rowOf(TEMPLATE_RULE);
    expect(found).toMatchObject({
      host: ['eslint'],
      enabledBy: 'typescript-eslint/strict-type-checked',
    });
    expect(found?.internal).toStrictEqual([
      { gate: 'root', level: 'error', files: EVERY_TS, options: [TEMPLATE_OPTIONS] },
    ]);
  });

  it('[BR-1496-1] no-restricted-syntax is an ESLint row with one setting at error and no setting that is off', () => {
    const found = rowOf(NO_RESTRICTED_SYNTAX);
    expect(found?.host).toStrictEqual(['eslint']);
    expect(found?.internal).toHaveLength(1);
    expect(found?.internal.filter((setting) => setting.level === 'off')).toStrictEqual([]);
    expect(found?.internal[0]).toMatchObject({ gate: 'root', level: 'error' });
  });

  it('[BR-1496-2] [regression] require-await is a plain ESLint row with no off setting, so no spec is left out of it', () => {
    const found = rowOf(REQUIRE_AWAIT);
    expect(found?.host).toStrictEqual(['eslint']);
    expect(found?.internal.filter((setting) => setting.level === 'off')).toStrictEqual([]);
  });

  it('[BR-1496-3] [regression] the unreachable spec resolves the same rules as its sibling, require-await included', async () => {
    const target = await effectiveRules('eslint', UNREACHABLE_SPEC_FILE);
    const sibling = await effectiveRules('eslint', SIBLING_SPEC_FILE);
    expect(target[NO_RESTRICTED_SYNTAX]).toStrictEqual(sibling[NO_RESTRICTED_SYNTAX]);
    const differing = [...new Set([...Object.keys(target), ...Object.keys(sibling)])]
      .filter(
        (name) =>
          name !== NAMING_RULE && JSON.stringify(target[name]) !== JSON.stringify(sibling[name]),
      )
      .toSorted();
    expect(differing).toStrictEqual([]);
    expect(target[REQUIRE_AWAIT]).toBeDefined();
  });

  it('[BR-1496-4] [regression] oxlint resolves the same rules for the unreachable spec as for its sibling', async () => {
    const target = await effectiveRules('oxlint', UNREACHABLE_SPEC_FILE);
    const sibling = await effectiveRules('oxlint', SIBLING_SPEC_FILE);
    expect(target).toStrictEqual(sibling);
    expect(Object.keys(target).length).toBeGreaterThan(0);
  });

  it('[BR-1496-5] [regression] the sibling resolves a no-restricted-syntax entry, so two missing entries cannot pass', async () => {
    const sibling = await effectiveRules('eslint', SIBLING_SPEC_FILE);
    const entry = sibling[NO_RESTRICTED_SYNTAX];
    expect(Array.isArray(entry)).toBe(true);
    expect(Array.isArray(entry) ? entry[0] : undefined).toBe('error');
  });

  it('[STC-08] every row that typescript-eslint strict-type-checked enables is in the borrowed lists of the lint package', () => {
    const tagged = PRESET_ROWS.filter(
      (row) => row.enabledBy === 'typescript-eslint/strict-type-checked',
    );
    expect(tagged.length).toBeGreaterThan(0);
    const shipped = new Set([...borrowed.recommended, ...borrowed.typed].map((rule) => rule.id));
    expect(tagged.map((row) => row.id).filter((id) => !shipped.has(id))).toStrictEqual([]);
  });
});

describe('[repo-borrowed-rows] test files have no rule off of their own', () => {
  it('[BR-11] a spec file gets each rule that had a test-file off at the level of a source file @DL-321', async () => {
    const rulesOf = async (file: string) => ({
      ...(await effectiveRules('eslint', file)),
      ...(await effectiveRules('oxlint', file)),
    });
    const spec = await rulesOf(MEMO_SPEC_FILE);
    const source = await rulesOf(MEMO_SOURCE_FILE);
    for (const id of NO_OFF_RULES) {
      const name = `@better-effect/${id}`;
      expect(source[name], id).toBeDefined();
      expect(spec[name], id).toStrictEqual(source[name]);
    }
  });
});
