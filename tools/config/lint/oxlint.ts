import type { OxlintStatics } from '@better-effect/tools-lint-config';

export const OXLINT_STATICS: OxlintStatics = Object.freeze({
  $schema: './node_modules/oxlint/configuration_schema.json',
  plugins: Object.freeze(['eslint', 'typescript', 'unicorn', 'oxc', 'import']),
  jsPlugins: Object.freeze([
    './tools/lint-local/local.plugin.ts',
    Object.freeze({ name: '@better-effect', specifier: '@better-effect/lint' }),
  ]),
  categories: Object.freeze({ correctness: 'off' }),
  env: Object.freeze({ 'shared-node-browser': true }),
  ignorePatterns: Object.freeze([
    '**/dist/**',
    '**/.work-*/**',
    '**/out-tsc/**',
    'ai-plans/**',
    'artifacts/**',
  ]),
  options: Object.freeze({
    reportUnusedDisableDirectives: 'error',
    respectEslintDisableDirectives: false,
  }),
});
