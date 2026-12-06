import { repoConfigs } from '@better-effect/lint/internal';
import { defineConfig, globalIgnores, ts } from '@rslint/core';

const RSLINT_PLUGINS = ['@typescript-eslint', 'import', 'node', 'promise', 'unicorn'];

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
    plugins: RSLINT_PLUGINS,
  },
  ...repoConfigs.rslint.map((entry) =>
    entry.files === undefined
      ? { plugins: RSLINT_PLUGINS, rules: entry.rules }
      : { files: entry.files, plugins: RSLINT_PLUGINS, rules: entry.rules },
  ),
]);
