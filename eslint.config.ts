import { configs } from '@better-effect/lint';
import { defineConfig, globalIgnores } from 'eslint/config';
import tseslint from 'typescript-eslint';

export default defineConfig([
  globalIgnores([
    '**/node_modules/**',
    '**/dist/**',
    '**/.work-*/**',
    '**/out-tsc/**',
    'ai-plans/**',
    'artifacts/**',
    '.nx/**',
  ]),
  {
    files: ['**/*.ts'],
    extends: [tseslint.configs.strictTypeChecked],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-non-null-assertion': 'error',
      '@typescript-eslint/consistent-type-imports': [
        'error',
        { prefer: 'type-imports', fixStyle: 'separate-type-imports' },
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector: 'ExportAllDeclaration',
          message: 'Use named re-exports instead of "export *".',
        },
        {
          selector: 'ImportNamespaceSpecifier',
          message: 'Use named imports instead of "import * as".',
        },
        {
          selector: "ImportSpecifier[importKind='type']",
          message: 'Use a top-level "import type" statement.',
        },
        {
          selector: "ExportSpecifier[exportKind='type']",
          message: 'Use a top-level "export type" statement.',
        },
      ],
    },
  },
  ...configs.recommended,
  // EA-01 limits (D-H7-06, T-1144): no allow-list, no per-file disables; core source is held to 8, its tests to 10.
  {
    files: ['packages/**/*.ts', 'tools/**/*.ts'],
    rules: { complexity: ['error', 10], 'max-depth': ['error', 3] },
  },
  {
    files: ['packages/core/src/**/*.ts'],
    rules: { complexity: ['error', 8] },
  },
  // The unreachable spec reads the whole entry namespace and uses async bodies without await (T-1525).
  {
    files: ['packages/core/test/unreachable.spec.ts'],
    rules: { 'no-restricted-syntax': 'off', '@typescript-eslint/require-await': 'off' },
  },
  // Test code builds floating ops, Effect-shaped data and plain failure classes on purpose.
  {
    files: ['**/test/**', '**/*.spec.ts'],
    rules: {
      '@better-effect/no-floating-op': 'off',
      '@better-effect/forward-signal': 'off',
      '@better-effect/no-effect-data-shape': 'off',
      '@better-effect/no-tag-class-mismatch': 'off',
      // Tests build anonymous ops, count calls in shared variables, race promises and probe instanceof on purpose (T-990).
      '@better-effect/name-your-ops': 'off',
      '@better-effect/no-shared-op-state': 'off',
      '@better-effect/no-orphan-promise': 'off',
      '@better-effect/no-promise-all-in-op': 'off',
      '@better-effect/no-ignored-outcome': 'off',
      '@better-effect/no-instanceof-failure': 'off',
      '@better-effect/no-nonexhaustive-tag-switch': 'off',
      // Failure specs feed the old `_tag` discriminant on purpose to prove it no longer matches (T-1139).
      '@better-effect/no-underscore-tag': 'off',
    },
  },
  // Best-effort cleanup in the CLI ignores a failure on purpose; each catch carries a comment saying why (T-990).
  {
    files: [
      'packages/cli/src/bench/bundle.ts',
      'packages/cli/src/upgrade.ts',
      'packages/cli/src/worktree.ts',
    ],
    rules: { '@better-effect/no-empty-catch': 'off' },
  },
  // The switch over every Outcome kind is checked exhaustive by its return type; the file is frozen as a test path (T-990).
  {
    files: ['packages/test/src/expect.ts'],
    rules: { '@better-effect/no-nonexhaustive-tag-switch': 'off' },
  },
  // Tagged itself, the test assertion error, the CLI and repo scripts define plain Error subclasses.
  {
    files: [
      'packages/core/src/tagged.ts',
      'packages/test/src/expect.ts',
      'packages/cli/src/**',
      'tools/scripts/**',
    ],
    rules: { '@better-effect/no-tag-class-mismatch': 'off' },
  },
]);
