import { repoConfigs } from '@better-effect/lint/internal';
import { defineConfig, globalIgnores } from 'eslint/config';
import { importX } from 'eslint-plugin-import-x';
import jest from 'eslint-plugin-jest';
import node from 'eslint-plugin-n';
import promise from 'eslint-plugin-promise';
import unicorn from 'eslint-plugin-unicorn';
import tseslint from 'typescript-eslint';
import { sideTableDisables } from './tools/lint-local/side-table-disables.ts';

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
    plugins: { jest },
    settings: { jest: { globalPackage: '@rstest/core' } },
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
  },
  {
    files: ['**/*.ts'],
    plugins: { import: importX, node, promise, unicorn },
  },
  { linterOptions: { reportUnusedDisableDirectives: 'error' } },
  ...repoConfigs.eslint,
  {
    files: ['packages/*/src/**/*.ts'],
    processor: sideTableDisables(),
  },
]);
