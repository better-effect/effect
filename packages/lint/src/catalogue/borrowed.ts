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
  STRICT_BOOLEAN_SCOPE,
  STRICT_EQUAL_SPECS,
  TOOL_SCRIPT_TESTS,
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
  | 'typescript-eslint/eslint-recommended'
  | 'oxlint/correctness';

export interface BorrowedRow {
  readonly id: string;
  readonly host: readonly LintHost[];
  readonly internal: readonly InternalSetting[];
  readonly ids?: Readonly<Partial<Record<LintHost, string>>>;
  readonly enabledBy?: PresetSource;
}

const ALL: readonly LintHost[] = Object.freeze<LintHost[]>(['eslint', 'oxlint']);
const ESLINT: readonly LintHost[] = Object.freeze<LintHost[]>(['eslint']);
const OXLINT: readonly LintHost[] = Object.freeze<LintHost[]>(['oxlint']);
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
const IN_PLACE_OPTIONS = Object.freeze({ allowExpressionStatement: false });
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
  'packages/test/test/support/async.ts',
]);
const PINNED_SYNC_REASON =
  'a spec pins a synchronous throw, a finally order, a promise identity or a rejection timing';
const RESOURCE_SPEC_FILES: readonly string[] = Object.freeze([
  'packages/core/test/resource.spec.ts',
]);
const GATE_SCRIPT_FILES: readonly string[] = Object.freeze([
  'tools/scripts/behaviour-coverage.ts',
  'tools/scripts/vocabulary-check.ts',
]);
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
  const forOthers = (files: readonly string[], max: number): InternalSetting => ({
    ...on(files, [max]),
    hosts: ESLINT,
  });
  const oxlint = (max: number, files?: readonly string[]): InternalSetting => ({
    gate: 'root',
    level: 'error',
    options: [{ max }],
    hosts: OXLINT,
    ...(files === undefined ? {} : { files }),
  });
  const narrower = library === undefined ? [] : [forOthers(LIB, library), oxlint(library, LIB)];
  return {
    id,
    host: ALL,
    internal: [forOthers(CODE, everywhere), oxlint(everywhere), ...narrower],
  };
}

export const BORROWED_ROWS: readonly BorrowedRow[] = Object.freeze(
  deepFreeze<BorrowedRow[]>([
    plain('@typescript-eslint/no-explicit-any', ALL),
    plain('@typescript-eslint/no-non-null-assertion', ALL),
    plain('@typescript-eslint/prefer-nullish-coalescing', ESLINT),
    plain('@typescript-eslint/prefer-readonly', ESLINT),
    {
      id: '@typescript-eslint/no-shadow',
      host: ESLINT,
      internal: [changedError(SHADOW_OPTIONS)],
    },
    { id: '@typescript-eslint/prefer-optional-chain', host: ESLINT, internal: [CHANGED_ON] },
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
      internal: [
        on(TS),
        rootOff(PINNED_SYNC_FILES, PINNED_SYNC_REASON),
        rootOff(RESOURCE_SPEC_FILES, 'until #1014'),
        rootOff(GATE_SCRIPT_FILES, 'until #1040 and #1591'),
      ],
    },
    { ...plain('@typescript-eslint/no-implied-eval', ALL), ids: { oxlint: 'no-implied-eval' } },
    {
      id: 'import/consistent-type-specifier-style',
      host: OXLINT,
      internal: [on(TS, ['prefer-top-level'])],
    },
    {
      id: 'import/no-namespace',
      host: OXLINT,
      internal: [on(TS), rootOff(UNREACHABLE_SPEC, UNREACHABLE_REASON)],
    },
    { id: 'import/no-cycle', host: OXLINT, internal: [on(TS, [{ ignoreTypes: true }])] },
    {
      id: 'no-restricted-syntax',
      host: ESLINT,
      internal: [
        { ...on(TS, ESLINT_SELECTORS), hosts: ESLINT },
        { ...rootOff(UNREACHABLE_SPEC, UNREACHABLE_REASON), hosts: ESLINT },
      ],
    },
    {
      id: '@typescript-eslint/require-await',
      host: ESLINT,
      internal: [rootOff(UNREACHABLE_SPEC, UNREACHABLE_REASON)],
    },
    limit('complexity', COMPLEXITY_LIMIT, LIBRARY_COMPLEXITY_LIMIT),
    limit('max-depth', DEPTH_LIMIT),
    {
      id: 'local/no-export-all',
      host: ALL,
      internal: [
        { ...on(TS), hosts: OXLINT },
        { ...CHANGED_ON, hosts: ESLINT },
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
    plain('node/no-process-exit', ESLINT),
    plain('node/no-deprecated-api', ESLINT),
    plain('node/no-unsupported-features/node-builtins', ESLINT),
    plain('node/no-unsupported-features/es-builtins', ESLINT),
    plain('node/no-unsupported-features/es-syntax', ESLINT),
    plain('no-param-reassign', ESLINT),
    plain('@typescript-eslint/dot-notation', ESLINT),
    { id: 'eqeqeq', host: ESLINT, internal: [on(TS, ['always', { null: 'ignore' }])] },
    {
      id: 'no-template-curly-in-string',
      host: ESLINT,
      internal: [on(TS), testOff(TEMPLATE_TEXT_REASON)],
    },
    plain('oxc/no-accumulating-spread', OXLINT),
    { id: 'unicorn/no-array-sort', host: OXLINT, internal: [on(TS, [IN_PLACE_OPTIONS])] },
    { id: 'unicorn/no-array-reverse', host: OXLINT, internal: [on(TS, [IN_PLACE_OPTIONS])] },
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
