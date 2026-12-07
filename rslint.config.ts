import { repoConfigs } from '@better-effect/lint/internal';
import { defineConfig, globalIgnores, ts } from '@rslint/core';

const RSLINT_PLUGINS = ['@typescript-eslint', 'import', 'node', 'promise', 'unicorn'];

const usesBuiltinPlugin = (ruleId: string): boolean =>
  RSLINT_PLUGINS.some((plugin) => ruleId.startsWith(`${plugin}/`));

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
  ...repoConfigs.rslint.map((entry) => {
    if (entry.files === undefined) {
      return entry;
    }
    const block = { files: entry.files, rules: entry.rules };
    return Object.keys(entry.rules).some(usesBuiltinPlugin)
      ? { ...block, plugins: RSLINT_PLUGINS }
      : block;
  }),
]);
