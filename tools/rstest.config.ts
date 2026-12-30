import path from 'node:path';
import { defineConfig } from '@rstest/core';

const SOURCE_CONDITION = '--conditions=@better-effect/source';

const source = (name: string): string =>
  path.resolve(import.meta.dirname, `../packages/${name}/src/index.ts`);

export default defineConfig({
  include: ['scripts/test/**/*.spec.ts', 'lint-fixtures/test/**/*.spec.ts'],
  testEnvironment: 'node',
  testTimeout: 60_000,
  pool: { execArgv: [SOURCE_CONDITION] },
  passWithNoTests: true,
  env: {
    FIXTURE_BASE_CONFIG: path.resolve(import.meta.dirname, '../tsconfig.base.json'),
    FIXTURE_PACKAGES_FOLDER: 'packages',
  },
  source: {
    include: [
      path.resolve(import.meta.dirname, '../docs'),
      path.resolve(import.meta.dirname, '../packages'),
      path.resolve(import.meta.dirname, '../ze-factory'),
    ],
  },
  resolve: {
    alias: {
      '@better-effect/core': source('core'),
      '@better-effect/kernel': source('kernel'),
      '@better-effect/schedule': source('schedule'),
      '@better-effect/cache': source('cache'),
      '@better-effect/wire': source('wire'),
      '@better-effect/test': source('test'),
      '@better-effect/tools-lint-api': source('tools/lint-api'),
    },
  },
});
