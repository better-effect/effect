import { repoConfigs } from '@better-effect/lint/internal';
import { defineConfig, globalIgnores } from '@rslint/core';

export default defineConfig([
  globalIgnores([
    '**/node_modules/**',
    '**/dist/**',
    '**/.work-*/**',
    '**/out-tsc/**',
    'ai-plans/**',
    'artifacts/**',
  ]),
  {
    files: ['**/*.ts'],
    languageOptions: { parserOptions: { projectService: true } },
    plugins: ['@typescript-eslint', 'import', 'node', 'unicorn'],
  },
  ...repoConfigs.rslint.map((entry) =>
    entry.files === undefined ? entry : { files: entry.files, rules: entry.rules },
  ),
]);
