export const TS: readonly string[] = Object.freeze(['**/*.ts']);
export const CODE: readonly string[] = Object.freeze(['packages/**/*.ts', 'tools/**/*.ts']);
export const SRC: readonly string[] = Object.freeze(['packages/*/src/**/*.ts']);
export const TOOL_PACKAGE_SRC: readonly string[] = Object.freeze(['packages/tools/*/src/**/*.ts']);
export const CHANGED_SOURCES: readonly string[] = Object.freeze([...SRC, ...TOOL_PACKAGE_SRC]);
export const DEPENDENCY_SCOPE: readonly string[] = Object.freeze([
  ...SRC,
  'tools/lint-fixtures/violations/published-package/src/**/*.ts',
]);
export const CONSOLE_SCOPE: readonly string[] = Object.freeze([
  ...SRC,
  'tools/lint-fixtures/violations/console-call.ts',
]);
export const TOOLING_PACKAGES: readonly string[] = Object.freeze([
  'packages/cli/**',
  'packages/lint/**',
  'packages/tools/**',
]);
export const LIB: readonly string[] = Object.freeze([
  'packages/core/src/**/*.ts',
  'packages/kernel/src/**/*.ts',
]);
export const KERNEL: readonly string[] = Object.freeze(['packages/kernel/**']);
export const KERNEL_SRC: readonly string[] = Object.freeze(['packages/kernel/src/**/*.ts']);
export const THROW_DEBT: readonly string[] = Object.freeze([
  'packages/kernel/src/internal/ending.ts',
  'packages/kernel/src/op.ts',
  'packages/kernel/src/result.ts',
]);
export const TOOLS: readonly string[] = Object.freeze(['tools/**/*.ts']);
export const TEST: readonly string[] = Object.freeze(['**/test/**', '**/*.spec.ts']);
export const SPEC_FILES: readonly string[] = Object.freeze([
  'packages/*/test/**',
  'tools/**/test/**',
  '**/*.spec.ts',
]);
export const STRICT_EQUAL_SPECS: readonly string[] = Object.freeze(['packages/core/test/**']);
export const UNREACHABLE_SPEC: readonly string[] = Object.freeze([
  'packages/core/test/unreachable.spec.ts',
]);
export const NAME_CLASS_EXEMPT: readonly string[] = Object.freeze([
  'packages/kernel/src/named-error.ts',
  'packages/cli/src/**',
  'tools/scripts/**',
]);
export const CONFIG_FILES: readonly string[] = Object.freeze([
  '**/*.config.ts',
  'packages/lint/src/index.ts',
  'tools/lint-local/plugin.ts',
]);
export const GENERIC_ERROR_DEBT: readonly string[] = Object.freeze([
  'packages/cli/src/bench/runtime.ts',
  'packages/cli/src/bench/tests-read.ts',
  'packages/cli/src/polish.ts',
  'packages/cli/src/polish/launchers.ts',
  'packages/cli/src/worktree.ts',
  'packages/core/src/resource.ts',
  'packages/kernel/src/result.ts',
  'packages/kernel/src/unreachable.ts',
  'packages/lint/src/catalogue.ts',
  'packages/lint/src/catalogue/rows.ts',
  'packages/lint/src/kit/create-rule.ts',
  'packages/lint/src/kit/typed.ts',
  'packages/lint/src/presets.ts',
  'packages/lint/src/rules/migrate-gen/sync.ts',
  'packages/wire/src/wire.ts',
  'tools/scripts/behaviour-coverage.ts',
  'tools/scripts/check-boundaries.ts',
  'tools/scripts/lint-parity.ts',
]);
export const TOOL_SCRIPTS: readonly string[] = Object.freeze(['tools/scripts/**/*.ts']);
export const TOOL_SCRIPT_TESTS: readonly string[] = Object.freeze(['tools/scripts/test/**']);
export const STRICT_BOOLEAN_SCOPE: readonly string[] = Object.freeze([
  ...CHANGED_SOURCES,
  ...TOOL_SCRIPTS,
]);
export const GLOB_ORDER: readonly (readonly string[])[] = Object.freeze([
  TS,
  CODE,
  SRC,
  CHANGED_SOURCES,
  DEPENDENCY_SCOPE,
  CONSOLE_SCOPE,
  TOOLING_PACKAGES,
  LIB,
  KERNEL,
  TOOLS,
  TEST,
  SPEC_FILES,
]);
