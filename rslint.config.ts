import { configs } from '@better-effect/lint';
import { defineConfig, globalIgnores, ts } from '@rslint/core';

export default defineConfig([
  globalIgnores([
    '**/node_modules/**',
    '**/dist/**',
    '**/.work-*/**',
    '**/out-tsc/**',
    'ai-plans/**',
    'artifacts/**',
  ]),
  ...ts.configs.strictTypeChecked,
  {
    files: ['**/*.ts'],
    languageOptions: { parserOptions: { projectService: true } },
    plugins: ['@typescript-eslint', 'import', 'node', 'promise', 'unicorn'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-non-null-assertion': 'error',
      '@typescript-eslint/prefer-nullish-coalescing': 'error',
      '@typescript-eslint/consistent-type-imports': [
        'error',
        { prefer: 'type-imports', fixStyle: 'separate-type-imports' },
      ],
      'import/consistent-type-specifier-style': ['error', 'prefer-top-level'],
      'import/no-namespace': 'error',
      'prefer-const': 'error',
      'import/no-default-export': 'error',
      'import/no-mutable-exports': 'error',
      'unicorn/prefer-number-properties': 'error',
      'promise/no-multiple-resolved': 'error',
      'node/no-process-exit': 'error',
      'node/no-deprecated-api': 'error',
      'node/no-unsupported-features/node-builtins': 'error',
      'node/no-unsupported-features/es-builtins': 'error',
      'node/no-unsupported-features/es-syntax': 'error',
      'no-param-reassign': 'error',
      eqeqeq: ['error', 'always', { null: 'ignore' }],
      'no-template-curly-in-string': 'error',
      // QG-02.2 (DL-20): no string evaluation in our source, lint plan §3.4.
      'no-eval': 'error',
      'no-new-func': 'error',
      '@typescript-eslint/no-implied-eval': 'error',
      'no-restricted-syntax': [
        'error',
        {
          selector: 'ExportAllDeclaration',
          message: 'Use named re-exports instead of "export *".',
        },
      ],
    },
  },
  {
    files: [
      'packages/*/src/**/*.ts',
      'tools/lint-fixtures/violations/published-package/src/**/*.ts',
    ],
    rules: {
      'import/no-extraneous-dependencies': [
        'error',
        { devDependencies: false, optionalDependencies: false, includeTypes: true },
      ],
      'node/no-unpublished-import': [
        'error',
        { convertPath: { 'src/**/*.ts': ['^src/(.+)\\.ts$', 'dist/$1.js'] } },
      ],
    },
  },
  ...configs.recommended,
  {
    files: ['**/*.config.ts', 'packages/lint/src/index.ts', 'tools/lint-local/plugin.ts'],
    rules: { 'import/no-default-export': 'off' },
  },
  {
    files: ['packages/*/src/**/*.ts', 'tools/lint-fixtures/violations/console-call.ts'],
    rules: { 'no-console': 'error' },
  },
  // EA-01 limits (D-H7-06, T-1144): no allow-list, no per-file disables; core source is held to 8, its tests to 10.
  {
    files: ['packages/**/*.ts', 'tools/**/*.ts'],
    rules: { complexity: ['error', 10], 'max-depth': ['error', 3] },
  },
  {
    files: ['packages/core/src/**/*.ts', 'packages/kernel/src/**/*.ts'],
    rules: { complexity: ['error', 8] },
  },
  {
    files: ['packages/*/src/**/*.ts'],
    rules: { '@better-effect/no-duplicate-error-name': ['error', { platformNames: 'all' }] },
  },
  // The unreachable spec reads the whole entry namespace to check the export and its count (T-1525).
  {
    files: ['packages/core/test/unreachable.spec.ts'],
    rules: { 'import/no-namespace': 'off', '@typescript-eslint/require-await': 'off' },
  },
  // Test code builds floating ops, Effect-shaped data and plain failure classes on purpose.
  {
    files: ['**/test/**', '**/*.spec.ts'],
    rules: {
      'no-template-curly-in-string': 'off',
      '@better-effect/no-floating-op': 'off',
      '@better-effect/forward-signal': 'off',
      '@better-effect/no-effect-data-shape': 'off',
      '@better-effect/no-name-class-mismatch': 'off',
      // Tests build anonymous ops, count calls in shared variables, race promises and probe instanceof on purpose (T-990).
      '@better-effect/name-your-ops': 'off',
      '@better-effect/no-shared-op-state': 'off',
      '@better-effect/no-orphan-promise': 'off',
      '@better-effect/no-promise-all-in-op': 'off',
      '@better-effect/no-ignored-outcome': 'off',
      '@better-effect/no-instanceof-failure': 'off',
      '@better-effect/no-nonexhaustive-switch': 'off',
      // Failure specs feed the old `_tag` discriminant on purpose to prove it no longer matches (T-1139).
      '@better-effect/no-underscore-tag': 'off',
    },
  },
  {
    files: [
      'packages/cli/src/bench/runtime.ts',
      'packages/cli/src/bench/tests-read.ts',
      'packages/cli/src/codemod.ts',
      'packages/cli/src/deps.ts',
      'packages/cli/src/polish.ts',
      'packages/cli/src/polish/launchers.ts',
      'packages/cli/src/repair.ts',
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
      'tools/scripts/release-version.ts',
    ],
    rules: { '@better-effect/no-generic-error': 'off' },
  },
  // Tagged itself, the CLI and repo scripts define plain Error subclasses.
  {
    files: ['packages/kernel/src/named-error.ts', 'packages/cli/src/**', 'tools/scripts/**'],
    rules: { '@better-effect/no-name-class-mismatch': 'off' },
  },
]);
