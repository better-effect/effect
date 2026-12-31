import { defineConfig } from '@rstest/core';

export default defineConfig({
  include: ['test/**/*.spec.ts'],
  pool: { execArgv: ['--conditions=@better-effect/source'] },
  testEnvironment: 'node',
  resolve: { conditionNames: ['@better-effect/source', 'import', 'default'] },
  testTimeout: 60_000,
  passWithNoTests: true,
});
