import { defineConfig, globalIgnores } from 'eslint/config';
import { createNodeResolver, importX } from 'eslint-plugin-import-x';
import jest from 'eslint-plugin-jest';
import node from 'eslint-plugin-n';
import promise from 'eslint-plugin-promise';
import unicorn from 'eslint-plugin-unicorn';
import tseslint from 'typescript-eslint';
import { withConditionalCases } from './tools/lint-local/conditional-cases.ts';
import { localEslintPlugin } from './tools/lint-local/eslint-plugin.ts';
import { repoLint } from '@better-effect/tools-lint-config';
import { LINT_CONFIG } from './tools/config/lint/index.ts';
import { sideTableDisables } from './tools/lint-local/side-table-disables.ts';

const COMMONJS_GLOBALS = {
  __dirname: 'readonly',
  __filename: 'readonly',
  exports: 'writable',
  module: 'writable',
  require: 'readonly',
} as const;

const MODULE_EXTENSIONS = ['.ts', '.js', '.mjs', '.cjs'];

const IMPORT_SETTINGS = {
  'import-x/extensions': MODULE_EXTENSIONS,
  'import-x/ignore': ['node_modules'],
  'import-x/resolver-next': [
    createNodeResolver({
      extensions: MODULE_EXTENSIONS,
      conditionNames: ['@better-effect/source', 'node', 'import', 'require', 'default'],
    }),
  ],
};

const { repoConfigs } = repoLint(import.meta.dirname, LINT_CONFIG);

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
    plugins: { jest: withConditionalCases(jest) },
    settings: {
      jest: { globalPackage: '@rstest/core' },
      node: { convertPath: { 'src/**/*.ts': ['^src/(.+)\\.ts$', 'dist/$1.js'] } },
    },
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
  },
  {
    files: ['**/*.ts'],
    plugins: { import: importX, local: localEslintPlugin, node, promise, unicorn },
    settings: IMPORT_SETTINGS,
  },
  { files: ['**/*.ts'], languageOptions: { globals: COMMONJS_GLOBALS } },
  { linterOptions: { reportUnusedDisableDirectives: 'error' } },
  ...repoConfigs.eslint,
  {
    files: ['packages/*/src/**/*.ts'],
    processor: sideTableDisables(),
  },
]);
