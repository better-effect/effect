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
  // Test code builds floating ops, Effect-shaped data and plain failure classes on purpose.
  {
    files: ['**/test/**', '**/*.spec.ts'],
    rules: {
      '@better-effect/no-floating-op': 'off',
      '@better-effect/forward-signal': 'off',
      '@better-effect/no-effect-data-shape': 'off',
      '@better-effect/no-tag-class-mismatch': 'off',
    },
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
