import type { InternalSetting, LintHost } from '../catalogue.ts';
import {
  CHANGED_SOURCES,
  CODE,
  CONFIG_FILES,
  CONSOLE_SCOPE,
  DEPENDENCY_SCOPE,
  KERNEL,
  LIB,
  SPEC_FILES,
  SRC,
  STRICT_BOOLEAN_SCOPE,
  STRICT_EQUAL_SPECS,
  TOOL_SCRIPT_TESTS,
  TOOL_SCRIPTS,
  TOOLS,
  TS,
  UNREACHABLE_SPEC,
} from './globs.ts';
import { PRESET_ROWS } from './borrowed-presets.ts';
import {
  CHANGED_ON,
  UNREACHABLE_REASON,
  changedError,
  deepFreeze,
  rootOff,
  testOff,
} from './internal-settings.ts';

export type PresetSource =
  | 'typescript-eslint/strict-type-checked'
  | 'typescript-eslint/eslint-recommended';

export interface BorrowedRow {
  readonly id: string;
  readonly host: readonly LintHost[];
  readonly internal: readonly InternalSetting[];
  readonly ids?: Readonly<Partial<Record<LintHost, string>>>;
  readonly enabledBy?: PresetSource;
}

const ESLINT: readonly LintHost[] = Object.freeze<LintHost[]>(['eslint']);
const OXLINT: readonly LintHost[] = Object.freeze<LintHost[]>(['oxlint']);
const FILE_WIDE_SCOPE: readonly string[] = Object.freeze([...SRC, ...TOOLS]);
const STRICT_BOOLEAN_OPTIONS = Object.freeze({
  allowString: false,
  allowNumber: false,
  allowNullableObject: true,
  allowNullableBoolean: false,
  allowNullableString: false,
  allowNullableNumber: false,
  allowNullableEnum: false,
  allowAny: false,
});
const ARRAY_TYPE_OPTIONS = Object.freeze({ default: 'array' });
const INFERRABLE_TYPE_OPTIONS = Object.freeze({ ignoreParameters: true });
const MEMBER_ACCESS_OPTIONS = Object.freeze({ accessibility: 'no-public' });
const CATCH_NAME_OPTIONS = Object.freeze({ name: 'error' });
const FILENAME_OPTIONS = Object.freeze({ case: 'kebabCase' });
const THEN_IN_TESTS_REASON =
  'tests watch a promise settle without blocking, build thenables on purpose and drive fake clocks; #2757 replaces this exemption';
const PARAM_NAMES_DEBT: readonly string[] = Object.freeze(['packages/wire/test/support/async.ts']);
const PARAM_NAMES_REASON = 'temporary until #2756';
const PREFER_FOR_OF_DEBT: readonly string[] = Object.freeze([
  'packages/lint/src/rules/no-weakmap-side-table.ts',
]);
const PREFER_FOR_OF_REASON = 'temporary until #2748';
const PROBE_FILES: readonly string[] = Object.freeze([
  'packages/tools/global-changes/src/global-changes-probe.ts',
]);
const PROBE_REASON =
  'the probe keeps index loops so a replaced array iterator cannot hide a change; #1802';
const IN_PLACE_OPTIONS = Object.freeze({ allowExpressionStatement: false });
const SORT_COMPARE_OPTIONS = Object.freeze({ ignoreStringArrays: true });
const SHADOW_OPTIONS = Object.freeze({
  ignoreTypeValueShadow: true,
  ignoreFunctionTypeParameterNameValueShadow: true,
});
const TEMPLATE_TEXT_REASON = 'test code writes placeholder text in plain strings on purpose';
const PINNED_SYNC_FILES: readonly string[] = Object.freeze([
  'packages/kernel/src/fake-clock.ts',
  'packages/kernel/src/internal/invoke.ts',
  'packages/kernel/test/fake-clock.spec.ts',
  'packages/test/test/fake-clock.spec.ts',
  'packages/core/test/transform.spec.ts',
]);
const PINNED_SYNC_REASON =
  'a spec pins a synchronous throw, a finally order, a promise identity or a rejection timing';
const GUARD_COPY_TESTS_REASON =
  'spec files are frozen paths; their guard copies move in a follow-up';
const COMPLEXITY_LIMIT = 10;
const LIBRARY_COMPLEXITY_LIMIT = 8;
const DEPTH_LIMIT = 3;

const EXPORT_ALL_SELECTOR = Object.freeze({
  selector: 'ExportAllDeclaration',
  message: 'Use named re-exports instead of "export *".',
});
const ESLINT_SELECTORS = Object.freeze([
  EXPORT_ALL_SELECTOR,
  Object.freeze({
    selector: 'ImportNamespaceSpecifier',
    message: 'Use named imports instead of "import * as".',
  }),
  Object.freeze({
    selector: "ImportSpecifier[importKind='type']",
    message: 'Use a top-level "import type" statement.',
  }),
  Object.freeze({
    selector: "ExportSpecifier[exportKind='type']",
    message: 'Use a top-level "export type" statement.',
  }),
]);

function on(files: readonly string[], options?: readonly unknown[]): InternalSetting {
  return { gate: 'root', level: 'error', files, ...(options === undefined ? {} : { options }) };
}

function plain(id: string, host: readonly LintHost[]): BorrowedRow {
  return { id, host, internal: [on(TS)] };
}

function specRule(id: string, options?: readonly unknown[]): BorrowedRow {
  return { id, host: ESLINT, internal: [on(SPEC_FILES, options)] };
}

function limit(id: string, everywhere: number, library?: number): BorrowedRow {
  const narrower = library === undefined ? [] : [on(LIB, [library])];
  return { id, host: ESLINT, internal: [on(CODE, [everywhere]), ...narrower] };
}

export const BORROWED_ROWS: readonly BorrowedRow[] = Object.freeze(
  deepFreeze<BorrowedRow[]>([
    plain('@typescript-eslint/no-explicit-any', ESLINT),
    plain('@typescript-eslint/no-non-null-assertion', ESLINT),
    plain('@typescript-eslint/prefer-nullish-coalescing', ESLINT),
    plain('@typescript-eslint/prefer-readonly', ESLINT),
    {
      id: '@typescript-eslint/no-shadow',
      host: ESLINT,
      internal: [changedError(SHADOW_OPTIONS)],
    },
    { id: '@typescript-eslint/prefer-optional-chain', host: ESLINT, internal: [CHANGED_ON] },
    {
      id: '@typescript-eslint/require-array-sort-compare',
      host: ESLINT,
      internal: [on(TS, [SORT_COMPARE_OPTIONS])],
    },
    {
      id: '@typescript-eslint/switch-exhaustiveness-check',
      host: ESLINT,
      internal: [
        on(TS, [
          {
            allowDefaultCaseForExhaustiveSwitch: true,
            considerDefaultExhaustiveForUnions: false,
            requireDefaultForNonUnion: true,
          },
        ]),
      ],
    },
    {
      id: '@typescript-eslint/promise-function-async',
      host: ESLINT,
      internal: [on(TS), rootOff(PINNED_SYNC_FILES, PINNED_SYNC_REASON)],
    },
    plain('@typescript-eslint/no-implied-eval', ESLINT),
    {
      id: '@typescript-eslint/method-signature-style',
      host: ESLINT,
      internal: [
        on(TS, ['property']),
        rootOff(
          ['packages/kernel/src/fake-clock.ts', 'packages/kernel/src/types.ts'],
          'temporary until #2286 (DL-384)',
        ),
      ],
    },
    { id: 'import/no-cycle', host: OXLINT, internal: [on(TS, [{ ignoreTypes: true }])] },
    {
      id: 'no-restricted-syntax',
      host: ESLINT,
      internal: [{ ...on(TS, ESLINT_SELECTORS), hosts: ESLINT }],
    },
    {
      id: '@typescript-eslint/require-await',
      host: ESLINT,
      internal: [rootOff(UNREACHABLE_SPEC, UNREACHABLE_REASON)],
    },
    limit('complexity', COMPLEXITY_LIMIT, LIBRARY_COMPLEXITY_LIMIT),
    limit('max-depth', DEPTH_LIMIT),
    {
      id: '@typescript-eslint/array-type',
      host: ESLINT,
      internal: [on(TS, [ARRAY_TYPE_OPTIONS])],
    },
    {
      id: '@typescript-eslint/consistent-type-definitions',
      host: ESLINT,
      internal: [on(TS, ['interface'])],
    },
    {
      id: '@typescript-eslint/consistent-indexed-object-style',
      host: ESLINT,
      internal: [on(TS, ['record'])],
    },
    {
      id: '@typescript-eslint/no-inferrable-types',
      host: ESLINT,
      internal: [on(TS, [INFERRABLE_TYPE_OPTIONS])],
    },
    {
      id: '@typescript-eslint/explicit-member-accessibility',
      host: ESLINT,
      internal: [on(TS, [MEMBER_ACCESS_OPTIONS])],
    },
    {
      id: '@typescript-eslint/class-literal-property-style',
      host: ESLINT,
      internal: [on(TS, ['fields'])],
    },
    {
      id: 'local/no-export-all',
      host: OXLINT,
      internal: [on(TS), CHANGED_ON],
    },
    {
      id: 'local/no-guard-copy',
      host: OXLINT,
      internal: [
        on(CHANGED_SOURCES),
        on(TOOL_SCRIPTS),
        rootOff(TOOL_SCRIPT_TESTS, GUARD_COPY_TESTS_REASON),
        { ...CHANGED_ON, files: [...CHANGED_SOURCES, ...TOOL_SCRIPTS] },
        { gate: 'changed', level: 'off', files: TOOL_SCRIPT_TESTS },
      ],
    },
    {
      id: 'local/no-module-state',
      host: ESLINT,
      internal: [
        { ...CHANGED_ON, files: CHANGED_SOURCES },
        { gate: 'changed', level: 'off', files: KERNEL },
      ],
    },
    {
      id: '@typescript-eslint/strict-boolean-expressions',
      host: ESLINT,
      internal: [
        { ...changedError(STRICT_BOOLEAN_OPTIONS), files: STRICT_BOOLEAN_SCOPE },
        { gate: 'changed', level: 'off', files: TOOL_SCRIPT_TESTS },
      ],
    },
    plain('prefer-const', ESLINT),
    plain('import/no-mutable-exports', ESLINT),
    plain('unicorn/prefer-number-properties', ESLINT),
    plain('unicorn/prefer-global-this', ESLINT),
    plain('unicorn/prefer-add-event-listener', ESLINT),
    plain('promise/no-multiple-resolved', ESLINT),
    plain('unicorn/no-for-each', ESLINT),
    plain('unicorn/no-array-reduce', ESLINT),
    plain('unicorn/prefer-at', ESLINT),
    plain('unicorn/prefer-string-replace-all', ESLINT),
    plain('unicorn/prefer-module', ESLINT),
    plain('unicorn/prefer-structured-clone', ESLINT),
    plain('unicorn/prefer-node-protocol', ESLINT),
    plain('promise/no-nesting', ESLINT),
    plain('promise/no-return-wrap', ESLINT),
    { id: 'unicorn/catch-error-name', host: ESLINT, internal: [on(TS, [CATCH_NAME_OPTIONS])] },
    { id: 'unicorn/filename-case', host: ESLINT, internal: [on(TS, [FILENAME_OPTIONS])] },
    {
      id: 'promise/prefer-await-to-then',
      host: ESLINT,
      internal: [on(TS), testOff(THEN_IN_TESTS_REASON)],
    },
    {
      id: 'promise/param-names',
      host: ESLINT,
      internal: [on(TS), rootOff(PARAM_NAMES_DEBT, PARAM_NAMES_REASON)],
    },
    plain('node/no-process-exit', ESLINT),
    plain('node/no-deprecated-api', ESLINT),
    plain('node/no-unsupported-features/node-builtins', ESLINT),
    plain('node/no-unsupported-features/es-builtins', ESLINT),
    plain('node/no-unsupported-features/es-syntax', ESLINT),
    plain('no-param-reassign', ESLINT),
    {
      id: '@typescript-eslint/dot-notation',
      host: ESLINT,
      internal: [on(TS), CHANGED_ON],
    },
    plain('@typescript-eslint/prefer-includes', ESLINT),
    plain('@typescript-eslint/prefer-string-starts-ends-with', ESLINT),
    plain('@typescript-eslint/prefer-regexp-exec', ESLINT),
    plain('@typescript-eslint/prefer-find', ESLINT),
    plain('@typescript-eslint/prefer-function-type', ESLINT),
    plain('@typescript-eslint/adjacent-overload-signatures', ESLINT),
    plain('@typescript-eslint/default-param-last', ESLINT),
    {
      id: '@typescript-eslint/prefer-for-of',
      host: ESLINT,
      internal: [
        on(TS),
        rootOff(PREFER_FOR_OF_DEBT, PREFER_FOR_OF_REASON),
        rootOff(PROBE_FILES, PROBE_REASON),
      ],
    },
    plain('object-shorthand', ESLINT),
    plain('prefer-template', ESLINT),
    plain('prefer-object-has-own', ESLINT),
    plain('logical-assignment-operators', ESLINT),
    plain('no-nested-ternary', ESLINT),
    plain('no-return-assign', ESLINT),
    plain('no-sequences', ESLINT),
    plain('no-multi-assign', ESLINT),
    plain('no-labels', ESLINT),
    plain('no-implicit-coercion', ESLINT),
    plain('yoda', ESLINT),
    plain('no-else-return', ESLINT),
    plain('no-lonely-if', ESLINT),
    plain('no-useless-return', ESLINT),
    plain('array-callback-return', ESLINT),
    plain('no-self-compare', ESLINT),
    plain('radix', ESLINT),
    plain('symbol-description', ESLINT),
    { id: 'eqeqeq', host: ESLINT, internal: [on(TS, ['always', { null: 'ignore' }])] },
    {
      id: 'no-template-curly-in-string',
      host: ESLINT,
      internal: [on(TS), testOff(TEMPLATE_TEXT_REASON)],
    },
    plain('oxc/no-accumulating-spread', OXLINT),
    plain('unicorn/no-abusive-eslint-disable', OXLINT),
    { id: 'local/no-file-wide-disable', host: OXLINT, internal: [on(FILE_WIDE_SCOPE)] },
    { id: 'unicorn/no-array-sort', host: ESLINT, internal: [on(TS, [IN_PLACE_OPTIONS])] },
    { id: 'unicorn/no-array-reverse', host: ESLINT, internal: [on(TS, [IN_PLACE_OPTIONS])] },
    {
      id: 'import/no-default-export',
      host: ESLINT,
      internal: [on(TS), rootOff(CONFIG_FILES, 'a tool loads the default export of these files')],
    },
    {
      id: 'import/no-extraneous-dependencies',
      host: ESLINT,
      internal: [
        on(DEPENDENCY_SCOPE, [
          { devDependencies: false, optionalDependencies: false, includeTypes: true },
        ]),
      ],
    },
    {
      id: 'node/no-unpublished-import',
      host: ESLINT,
      internal: [
        on(DEPENDENCY_SCOPE, [
          { convertPath: { 'src/**/*.ts': ['^src/(.+)\\.ts$', 'dist/$1.js'] } },
        ]),
      ],
    },
    { id: 'no-console', host: ESLINT, internal: [on(CONSOLE_SCOPE)] },
    specRule('jest/expect-expect', [{ assertFunctionNames: ['expect', 'expect*'] }]),
    specRule('jest/valid-expect', [{ maxArgs: 2 }]),
    specRule('jest/no-commented-out-tests'),
    specRule('jest/no-disabled-tests'),
    specRule('jest/no-focused-tests'),
    specRule('jest/no-identical-title'),
    specRule('jest/no-standalone-expect'),
    specRule('jest/valid-expect-in-promise'),
    specRule('jest/consistent-test-it', [{ fn: 'it', withinDescribe: 'it' }]),
    specRule('jest/no-alias-methods'),
    specRule('jest/no-duplicate-hooks'),
    { id: 'jest/prefer-strict-equal', host: ESLINT, internal: [on(STRICT_EQUAL_SPECS)] },
    specRule('jest/prefer-to-be'),
    specRule('jest/prefer-to-have-length'),
    specRule('jest/valid-title', [{ ignoreTypeOfDescribeName: true, ignoreTypeOfTestName: true }]),
    ...PRESET_ROWS,
  ]),
);
