import { defineConfig } from '@rstest/core';

export default defineConfig({
  include: ['test/**/*.spec.ts'],
  testEnvironment: 'node',
  testTimeout: 60_000,
  passWithNoTests: false,
  resolve: { conditionNames: ['@better-effect/source', 'import', 'default'] },
});
