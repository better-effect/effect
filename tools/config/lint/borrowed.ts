import { STRICT_BOOLEAN_OPTIONS, deepFreeze } from '@better-effect/lint/internal';
import type { LintHost } from '@better-effect/lint/internal';
import {
  CHANGED_SOURCES,
  CODE,
  CONFIG_FILES,
  CONSOLE_SCOPE,
  DEPENDENCY_SCOPE,
  LIB,
  SPEC_FILES,
  SRC,
  STRICT_BOOLEAN_SCOPE,
  STRICT_EQUAL_SPECS,
  TEST,
  TOOL_PACKAGE_SRC,
  TOOL_SCRIPTS,
  TOOLS,
  TS,
} from './scope-names.ts';
import type { Scope } from './scope-names.ts';
import { PRESET_ROWS } from './borrowed-presets.ts';
import { CHANGED_ON, ROOT_WARN, on, rootOff, rowBuilders } from '@better-effect/tools-lint-config';
import { PUBLIC_EXPORTS_OPTIONS } from './rule-settings.ts';
import type { BorrowedRow, RowBuilders } from '@better-effect/tools-lint-config';
import { WARN_REASON, testOff } from './settings.ts';

const ESLINT: readonly LintHost[] = Object.freeze<LintHost[]>(['eslint']);
const OXLINT: readonly LintHost[] = Object.freeze<LintHost[]>(['oxlint']);
const FILE_WIDE_SCOPE: Scope = Object.freeze([...SRC, ...TOOLS, 'ai-sdlc-tool-files'] as const);
const REFLECT_SCOPE: Scope = Object.freeze([...TOOL_PACKAGE_SRC, ...TOOL_SCRIPTS]);
const PASS_THROUGH_SCOPE: Scope = Object.freeze([...CHANGED_SOURCES, ...TOOL_SCRIPTS]);
const SHARED_COPY_SCOPE: Scope = Object.freeze([
  ...CHANGED_SOURCES,
  ...TOOL_SCRIPTS,
  ...SPEC_FILES,
]);
const ARRAY_TYPE_OPTIONS = Object.freeze({ default: 'array' });
const INFERRABLE_TYPE_OPTIONS = Object.freeze({ ignoreParameters: true });
const MEMBER_ACCESS_OPTIONS = Object.freeze({ accessibility: 'no-public' });
const CATCH_NAME_OPTIONS = Object.freeze({ name: 'error' });
const FILENAME_OPTIONS = Object.freeze({ case: 'kebabCase' });
const IN_PLACE_OPTIONS = Object.freeze({ allowExpressionStatement: false });
const SORT_COMPARE_OPTIONS = Object.freeze({ ignoreStringArrays: true });
const SHADOW_OPTIONS = Object.freeze({
  ignoreTypeValueShadow: true,
  ignoreFunctionTypeParameterNameValueShadow: true,
});
const TEMPLATE_TEXT_REASON = 'test code writes placeholder text in plain strings on purpose';
const TITLE_OPTIONS = Object.freeze({
  ignoreTypeOfDescribeName: true,
  ignoreTypeOfTestName: true,
  mustNotMatch: Object.freeze({
    it: Object.freeze([
      String.raw`^\[[^\]]+\][^ \[]`,
      "Put one space between the id and the text of the title. Fix: it('[CS-01] reads the file', …).",
    ]),
  }),
});
const COMPLEXITY_LIMIT = 10;
const LIBRARY_COMPLEXITY_LIMIT = 8;
const DEPTH_LIMIT = 3;

const ESLINT_SELECTORS = Object.freeze([
  Object.freeze({
    selector: "ImportSpecifier[importKind='type']",
    message: 'Use a top-level "import type" statement.',
  }),
  Object.freeze({
    selector: "ExportSpecifier[exportKind='type']",
    message: 'Use a top-level "export type" statement.',
  }),
]);

const BUILDERS: RowBuilders = rowBuilders({ ts: TS, code: CODE, lib: LIB, specFiles: SPEC_FILES });
const { plain, specRule, limit } = BUILDERS;

export const BORROWED_ROWS: readonly BorrowedRow[] = Object.freeze(
  deepFreeze<BorrowedRow[]>([
    plain('@typescript-eslint/no-explicit-any', ESLINT),
    plain('@typescript-eslint/no-non-null-assertion', ESLINT),
    plain('@typescript-eslint/prefer-nullish-coalescing', ESLINT),
    plain('@typescript-eslint/prefer-readonly', ESLINT),
    {
      id: '@typescript-eslint/no-shadow',
      host: ESLINT,
      internal: [on(TS, [SHADOW_OPTIONS])],
    },
    plain('@typescript-eslint/prefer-optional-chain', ESLINT),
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
    plain('@typescript-eslint/promise-function-async', ESLINT),
    plain('@typescript-eslint/no-implied-eval', ESLINT),
    {
      id: '@typescript-eslint/method-signature-style',
      host: ESLINT,
      internal: [on(TS, ['property'])],
    },
    plain('import/no-cycle', ESLINT),
    {
      id: 'no-restricted-syntax',
      host: ESLINT,
      internal: [{ ...on(TS, ESLINT_SELECTORS), hosts: ESLINT }],
    },
    plain('@typescript-eslint/require-await', ESLINT),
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
      id: 'local/no-guard-copy',
      host: OXLINT,
      internal: [
        on(CHANGED_SOURCES),
        on(TOOL_SCRIPTS),
        on(TEST),
        { ...CHANGED_ON, files: [...CHANGED_SOURCES, ...TOOL_SCRIPTS, ...TEST] },
      ],
    },
    {
      id: 'local/no-shared-copy',
      host: OXLINT,
      internal: [
        { ...ROOT_WARN, files: SHARED_COPY_SCOPE, reason: WARN_REASON },
        { ...CHANGED_ON, files: SHARED_COPY_SCOPE },
      ],
    },
    {
      id: 'local/no-overload-callback-copy',
      host: OXLINT,
      internal: [on(CHANGED_SOURCES), { ...CHANGED_ON, files: CHANGED_SOURCES }],
    },
    {
      id: 'local/no-constant-copy',
      host: OXLINT,
      internal: [
        { ...ROOT_WARN, files: CHANGED_SOURCES, reason: WARN_REASON },
        { ...CHANGED_ON, files: CHANGED_SOURCES },
      ],
    },
    {
      id: 'local/no-module-state',
      host: ESLINT,
      internal: [on(CHANGED_SOURCES), { ...CHANGED_ON, files: CHANGED_SOURCES }],
    },
    {
      id: 'local/no-reflect-get',
      host: OXLINT,
      internal: [
        { ...ROOT_WARN, files: REFLECT_SCOPE, reason: WARN_REASON },
        { ...CHANGED_ON, files: REFLECT_SCOPE },
      ],
    },
    {
      id: 'local/no-pass-through-module',
      host: OXLINT,
      internal: [
        { ...ROOT_WARN, files: PASS_THROUGH_SCOPE, reason: WARN_REASON },
        { ...CHANGED_ON, files: PASS_THROUGH_SCOPE },
      ],
    },
    {
      id: '@typescript-eslint/strict-boolean-expressions',
      host: ESLINT,
      internal: [on(STRICT_BOOLEAN_SCOPE, [STRICT_BOOLEAN_OPTIONS])],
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
    plain('unicorn/throw-new-error', ESLINT),
    plain('promise/no-nesting', ESLINT),
    plain('promise/no-return-wrap', ESLINT),
    { id: 'unicorn/catch-error-name', host: ESLINT, internal: [on(TS, [CATCH_NAME_OPTIONS])] },
    { id: 'unicorn/filename-case', host: ESLINT, internal: [on(TS, [FILENAME_OPTIONS])] },
    { id: 'promise/prefer-await-to-then', host: ESLINT, internal: [on(TS)] },
    {
      id: 'promise/param-names',
      host: ESLINT,
      internal: [on(TS)],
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
    plain('@typescript-eslint/prefer-for-of', ESLINT),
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
    {
      id: 'local/no-literal-expect',
      host: OXLINT,
      internal: [on(SPEC_FILES), { ...CHANGED_ON, files: SPEC_FILES }],
    },
    {
      id: 'local/exact-message-assertion',
      host: OXLINT,
      internal: [{ ...CHANGED_ON, files: SPEC_FILES }],
    },
    {
      id: 'local/no-loop-only-expect',
      host: ESLINT,
      internal: [
        { ...ROOT_WARN, files: SPEC_FILES, reason: WARN_REASON },
        { ...CHANGED_ON, files: SPEC_FILES },
      ],
    },
    {
      id: 'local/no-raw-git-env',
      host: OXLINT,
      internal: [
        { ...ROOT_WARN, files: SPEC_FILES, reason: WARN_REASON },
        { ...CHANGED_ON, files: SPEC_FILES },
      ],
    },
    {
      id: 'local/no-constant-restatement',
      host: OXLINT,
      internal: [
        { ...ROOT_WARN, files: SPEC_FILES, options: PUBLIC_EXPORTS_OPTIONS },
        { ...CHANGED_ON, files: SPEC_FILES },
      ],
    },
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
      internal: [on(DEPENDENCY_SCOPE)],
    },
    { id: 'no-console', host: ESLINT, internal: [on(CONSOLE_SCOPE)] },
    specRule('jest/expect-expect', [{ assertFunctionNames: ['expect', 'expect*', 'typeOnly'] }]),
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
    specRule('jest/valid-title', [TITLE_OPTIONS]),
    ...PRESET_ROWS,
  ]),
);
