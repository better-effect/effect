import { defineConfig, globalIgnores } from 'eslint/config';
import tseslint from 'typescript-eslint';

export default defineConfig([
  globalIgnores([
    '**/node_modules/**',
    '**/dist/**',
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
]);
