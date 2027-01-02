import { defineConfig } from '@rstest/core';

export default defineConfig({
  include: ['test/**/*.spec.ts'],
  testEnvironment: 'node',
  testTimeout: 60_000,
  pool: { execArgv: ['--conditions=@better-effect/source'] },
  passWithNoTests: true,
  resolve: { conditionNames: ['@better-effect/source', 'import', 'default'] },
});
