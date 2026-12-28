import path from 'node:path';
import { defineConfig } from '@rstest/core';

export default defineConfig({
  include: ['test/**/*.spec.ts'],
  testEnvironment: 'node',
  testTimeout: 60_000,
  pool: { execArgv: ['--conditions=@better-effect/source'] },
  passWithNoTests: true,
  env: {
    FIXTURE_BASE_CONFIG: path.resolve(import.meta.dirname, '../../../tsconfig.base.json'),
    FIXTURE_PACKAGES_FOLDER: 'packages',
  },
  resolve: { conditionNames: ['@better-effect/source', 'import', 'default'] },
});
